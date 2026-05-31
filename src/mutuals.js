const demoFollowing = [
  user("1", "openai", "OpenAI", 5200000, 800, true),
  user("2", "nasa", "NASA", 84000000, 180, true),
  user("3", "youtube", "YouTube", 79000000, 1200, true),
  user("4", "mrbeast", "MrBeast", 31000000, 420, true),
  user("5", "billgates", "Bill Gates", 65000000, 620, true),
  user("6", "netflix", "Netflix", 23000000, 1400, true),
];

const demoFollowers = demoFollowing.slice(0, 5);

export const demoScan = {
  viewer: {
    id: "100",
    username: "somsom786",
    name: "sombody",
    description: "im a nobody",
    verified: true,
    publicMetrics: {
      followersCount: 2892,
      followingCount: 4156,
    },
  },
  following: demoFollowing,
  followers: demoFollowers,
  sourceFollows: [
    follows("openai", ["elonmusk", "x", "sama", "satyanadella", "karpathy"]),
    follows("nasa", ["elonmusk", "spacex", "natgeo", "esa", "neiltyson"]),
    follows("youtube", ["mrbeast", "google", "netflix", "taylorswift13", "cristiano"]),
    follows("mrbeast", ["elonmusk", "youtube", "cristiano", "taylorswift13", "google"]),
    follows("billgates", ["elonmusk", "openai", "satyanadella", "barackobama", "who"]),
  ],
};

const HANDLE_PATTERN = /^[a-z0-9_]{1,20}$/;

export function normalizeHandle(value) {
  if (value === null || value === undefined) {
    return "";
  }

  let text = String(value).trim();
  if (!text) {
    return "";
  }

  text = text
    .replace(/^https?:\/\/(www\.)?(twitter|x)\.com\//i, "")
    .replace(/[?#].*$/, "")
    .replace(/^@+/, "")
    .split("/")[0]
    .trim()
    .toLowerCase();

  const match = text.match(/[a-z0-9_]{1,20}/i);
  if (!match) {
    return "";
  }

  const handle = match[0].toLowerCase();
  return HANDLE_PATTERN.test(handle) ? handle : "";
}

export function formatHandle(handle) {
  const normalized = normalizeHandle(handle);
  return normalized ? `@${normalized}` : "";
}

export function normalizeUser(value) {
  if (!value || typeof value !== "object") {
    return null;
  }

  const username = normalizeHandle(value.username || value.handle || value.screen_name);
  if (!username) {
    return null;
  }

  const metrics = value.public_metrics || value.publicMetrics || {};

  return {
    id: String(value.id || username),
    username,
    name: String(value.name || formatHandle(username)).trim(),
    description: String(value.description || value.bio || "").trim(),
    verified: Boolean(value.verified || value.is_blue_verified),
    protected: Boolean(value.protected),
    publicMetrics: {
      followersCount: toNumber(metrics.followers_count ?? metrics.followersCount),
      followingCount: toNumber(metrics.following_count ?? metrics.followingCount),
      tweetCount: toNumber(metrics.tweet_count ?? metrics.tweetCount),
      listedCount: toNumber(metrics.listed_count ?? metrics.listedCount),
    },
  };
}

export function uniqueUsers(values = []) {
  const users = [];
  const seen = new Set();

  for (const value of values) {
    const userValue = normalizeUser(value);
    if (!userValue) {
      continue;
    }

    const key = userKey(userValue);
    if (!seen.has(key)) {
      seen.add(key);
      users.push(userValue);
    }
  }

  return users;
}

export function getMutualUsers(following = [], followers = []) {
  const followerKeys = new Set(uniqueUsers(followers).map(userKey));
  return uniqueUsers(following).filter((account) => followerKeys.has(userKey(account)));
}

export function rankDiscoveredAccounts(input, options = {}) {
  const {
    minMutuals = 2,
    limit = 50,
  } = options;

  const viewer = normalizeUser(input.viewer);
  const following = uniqueUsers(input.following);
  const followers = uniqueUsers(input.followers);
  const mutuals = getMutualUsers(following, followers);
  const followedKeys = new Set(following.map(userKey));
  const viewerKey = viewer ? userKey(viewer) : "";
  const mutualKeys = new Set(mutuals.map(userKey));
  const candidates = new Map();
  let scannedEdges = 0;

  for (const sourceGroup of input.sourceFollows || []) {
    const source = normalizeUser(sourceGroup.source);
    if (!source || !mutualKeys.has(userKey(source))) {
      continue;
    }

    for (const followed of uniqueUsers(sourceGroup.following)) {
      scannedEdges += 1;
      const key = userKey(followed);
      if (!key || key === viewerKey || followedKeys.has(key)) {
        continue;
      }

      if (!candidates.has(key)) {
        candidates.set(key, {
          ...followed,
          mutuals: [],
          mutualCount: 0,
          score: 0,
        });
      }

      const candidate = candidates.get(key);
      if (!candidate.mutuals.some((mutual) => userKey(mutual) === userKey(source))) {
        candidate.mutuals.push(source);
        candidate.mutualCount = candidate.mutuals.length;
        candidate.score = scoreCandidate(candidate);
      }
    }
  }

  const recommendations = Array.from(candidates.values())
    .filter((candidate) => candidate.mutualCount >= minMutuals)
    .sort(compareRecommendations)
    .slice(0, limit);

  return {
    viewer,
    recommendations,
    stats: {
      followingCount: following.length,
      followersCount: followers.length,
      mutualCount: mutuals.length,
      scannedMutuals: new Set((input.sourceFollows || []).map((group) => {
        const source = normalizeUser(group.source);
        return source ? userKey(source) : "";
      }).filter(Boolean)).size,
      scannedEdges,
      discoveredCandidates: candidates.size,
      recommendations: recommendations.length,
      minMutuals,
    },
  };
}

export function createDemoScan(handle = "somsom786") {
  const viewer = {
    ...demoScan.viewer,
    username: normalizeHandle(handle) || demoScan.viewer.username,
  };

  return rankDiscoveredAccounts({
    ...demoScan,
    viewer,
  }, {
    minMutuals: 2,
    limit: 25,
  });
}

function scoreCandidate(candidate) {
  const followers = candidate.publicMetrics.followersCount || 0;
  const following = candidate.publicMetrics.followingCount || 0;
  const audienceSignal = Math.log10(Math.max(10, followers));
  const selectivitySignal = following > 0 ? Math.min(2, followers / following) : 1;
  return candidate.mutualCount * 100 + audienceSignal + selectivitySignal + Number(candidate.verified);
}

function compareRecommendations(a, b) {
  return (
    b.mutualCount - a.mutualCount ||
    Number(b.verified) - Number(a.verified) ||
    b.publicMetrics.followersCount - a.publicMetrics.followersCount ||
    a.username.localeCompare(b.username)
  );
}

function userKey(value) {
  const account = normalizeUser(value);
  return account ? account.id || account.username : "";
}

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function user(id, username, name, followersCount, followingCount, verified = false) {
  return {
    id,
    username,
    name,
    verified,
    publicMetrics: {
      followersCount,
      followingCount,
    },
  };
}

function follows(sourceUsername, usernames) {
  return {
    source: demoFollowing.find((account) => account.username === sourceUsername),
    following: usernames.map((username) => popularUser(username)),
  };
}

function popularUser(username) {
  const accounts = {
    barackobama: ["Barack Obama", 132000000, 540000],
    cristiano: ["Cristiano Ronaldo", 112000000, 70],
    elonmusk: ["Elon Musk", 220000000, 1200],
    esa: ["ESA", 1800000, 480],
    google: ["Google", 32000000, 320],
    karpathy: ["Andrej Karpathy", 1100000, 770],
    mrbeast: ["MrBeast", 31000000, 420],
    natgeo: ["National Geographic", 29000000, 120],
    neiltyson: ["Neil deGrasse Tyson", 14500000, 410],
    netflix: ["Netflix", 23000000, 1400],
    openai: ["OpenAI", 5200000, 800],
    sama: ["Sam Altman", 3900000, 2800],
    satyanadella: ["Satya Nadella", 3200000, 350],
    spacex: ["SpaceX", 39000000, 120],
    taylorswift13: ["Taylor Swift", 95000000, 0],
    who: ["World Health Organization", 12000000, 1800],
    x: ["X", 68000000, 1],
  };
  const [name, followersCount, followingCount] = accounts[username] || [displayName(username), 1000000, 500];
  return user(`popular-${username}`, username, name, followersCount, followingCount, true);
}

function displayName(username) {
  return username
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
