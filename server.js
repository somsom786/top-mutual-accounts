import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createDemoScan,
  normalizeHandle,
  normalizeUser,
  rankDiscoveredAccounts,
} from "./src/mutuals.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const port = Number.parseInt(process.env.PORT || "3001", 10);
const xBearerToken = process.env.X_BEARER_TOKEN || "";
const maxRelationAccounts = Number.parseInt(process.env.X_RELATION_LIMIT || "10000", 10);
const maxScannedMutuals = Number.parseInt(process.env.X_SCAN_MUTUAL_LIMIT || "30", 10);
const maxRecommendations = Number.parseInt(process.env.X_RECOMMENDATION_LIMIT || "50", 10);
const minMutuals = Number.parseInt(process.env.X_MIN_MUTUALS || "2", 10);

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

const userFields = [
  "description",
  "id",
  "name",
  "protected",
  "public_metrics",
  "username",
  "verified",
].join(",");

function sendFile(response, filePath, ext) {
  response.writeHead(200, { "Content-Type": mimeTypes[ext] || "text/plain; charset=utf-8" });
  createReadStream(filePath).pipe(response);
}

function sendJson(response, payload, status = 200) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

function sendSse(response, event, payload) {
  response.write(`event: ${event}\n`);
  response.write(`data: ${JSON.stringify(payload)}\n\n`);
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);

  if (url.pathname === "/api/status") {
    sendJson(response, {
      tokenConfigured: Boolean(xBearerToken),
      maxRelationAccounts,
      maxScannedMutuals,
      maxRecommendations,
      minMutuals,
    });
    return;
  }

  if (url.pathname === "/api/scan") {
    await handleScan(url, response);
    return;
  }

  const requestPath = url.pathname === "/" ? "/index.html" : url.pathname;
  const normalizedPath = path.normalize(decodeURIComponent(requestPath)).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(__dirname, normalizedPath);

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }

    sendFile(response, filePath, path.extname(filePath));
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
});

async function handleScan(url, response) {
  response.writeHead(200, {
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "Content-Type": "text/event-stream; charset=utf-8",
    "X-Accel-Buffering": "no",
  });

  const handle = normalizeHandle(url.searchParams.get("handle") || "");
  if (!handle) {
    sendSse(response, "scan-error", { message: "Enter a valid X handle." });
    response.end();
    return;
  }

  try {
    const result = xBearerToken
      ? await scanWithXApi(handle, (payload) => sendSse(response, "progress", payload))
      : await scanDemo(handle, (payload) => sendSse(response, "progress", payload));

    sendSse(response, "done", result);
  } catch (error) {
    sendSse(response, "scan-error", {
      message: error.message || "Scan failed.",
    });
  } finally {
    response.end();
  }
}

async function scanDemo(handle, progress) {
  progress({
    phase: "demo",
    message: "No X_BEARER_TOKEN found, showing demo-shaped results.",
  });
  await wait(250);
  progress({
    phase: "demo",
    message: `Demo scan for @${handle} complete.`,
  });
  return {
    mode: "demo",
    ...createDemoScan(handle),
  };
}

async function scanWithXApi(handle, progress) {
  const client = createXClient(xBearerToken);

  progress({ phase: "resolve", message: `Resolving @${handle}.` });
  const viewer = await client.getUserByUsername(handle);

  progress({ phase: "viewer", message: `Fetching accounts @${handle} follows.` });
  const following = await client.getFollowing(viewer.id, maxRelationAccounts);

  progress({ phase: "viewer", message: `Fetching accounts that follow @${handle}.` });
  const followers = await client.getFollowers(viewer.id, maxRelationAccounts);
  const followerIds = new Set(followers.map((account) => account.id));
  const mutuals = following
    .filter((account) => followerIds.has(account.id))
    .sort((a, b) => b.publicMetrics.followersCount - a.publicMetrics.followersCount);
  const sources = mutuals.slice(0, maxScannedMutuals);
  const sourceFollows = [];

  progress({
    phase: "network",
    message: `Found ${mutuals.length} follow-back mutuals. Scanning ${sources.length}.`,
    stats: {
      followingCount: following.length,
      followersCount: followers.length,
      mutualCount: mutuals.length,
      scannedMutuals: sources.length,
    },
  });

  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index];
    progress({
      phase: "scan",
      message: `Scanning @${source.username} (${index + 1}/${sources.length}).`,
      current: index + 1,
      total: sources.length,
    });

    try {
      const sourceFollowing = await client.getFollowing(source.id, maxRelationAccounts);
      sourceFollows.push({ source, following: sourceFollowing });
    } catch (error) {
      progress({
        phase: "scan",
        message: `Skipped @${source.username}: ${error.message}`,
        current: index + 1,
        total: sources.length,
      });
    }
  }

  const result = rankDiscoveredAccounts({
    viewer,
    following,
    followers,
    sourceFollows,
  }, {
    minMutuals,
    limit: maxRecommendations,
  });

  return {
    mode: "api",
    ...result,
  };
}

function createXClient(token) {
  async function request(endpoint) {
    const response = await fetch(`https://api.x.com${endpoint}`, {
      headers: {
        "Authorization": `Bearer ${token}`,
      },
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = payload.detail || payload.title || payload.errors?.[0]?.detail || response.statusText;
      throw new Error(`X API ${response.status}: ${detail}`);
    }

    return payload;
  }

  async function getUserByUsername(username) {
    const payload = await request(`/2/users/by/username/${encodeURIComponent(username)}?user.fields=${userFields}`);
    const account = normalizeUser(payload.data);
    if (!account) {
      throw new Error(`Could not resolve @${username}.`);
    }

    return account;
  }

  async function paginateUsers(endpoint, limit) {
    const users = [];
    let tokenParam = "";

    while (users.length < limit) {
      const separator = endpoint.includes("?") ? "&" : "?";
      const payload = await request(`${endpoint}${separator}user.fields=${userFields}&max_results=1000${tokenParam}`);
      users.push(...(payload.data || []).map(normalizeUser).filter(Boolean));

      const nextToken = payload.meta?.next_token;
      if (!nextToken) {
        break;
      }

      tokenParam = `&pagination_token=${encodeURIComponent(nextToken)}`;
      await wait(150);
    }

    return users.slice(0, limit);
  }

  return {
    getUserByUsername,
    getFollowing(userId, limit) {
      return paginateUsers(`/2/users/${encodeURIComponent(userId)}/following`, limit);
    },
    getFollowers(userId, limit) {
      return paginateUsers(`/2/users/${encodeURIComponent(userId)}/followers`, limit);
    },
  };
}

function wait(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

server.listen(port, () => {
  console.log(`top-mutual-accounts available at http://localhost:${port}`);
});
