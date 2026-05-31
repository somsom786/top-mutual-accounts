import {
  createDemoScan,
  formatHandle,
  getMutualUsers,
  normalizeHandle,
  normalizeUser,
  rankDiscoveredAccounts,
  uniqueUsers,
} from "./src/mutuals.js";

const isBrowser = typeof document !== "undefined";
const logEl = isBrowser ? document.getElementById("log") : null;
const summaryEl = isBrowser ? document.getElementById("summary") : null;

let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    passed += 1;
    write("pass", `PASS ${label}`);
  } else {
    failed += 1;
    write("fail", `FAIL ${label}`);
  }
}

function equal(actual, expected, label) {
  assert(Object.is(actual, expected), `${label} (expected ${expected}, got ${actual})`);
}

function write(className, text) {
  if (isBrowser) {
    logEl.innerHTML += `<span class="${className}">${escapeHtml(text)}</span>\n`;
  } else {
    console.log(text);
  }
}

function finish() {
  const summary = failed === 0
    ? `All ${passed} tests passed`
    : `${failed} failed / ${passed} passed`;

  if (isBrowser) {
    summaryEl.innerHTML = `<span class="${failed === 0 ? "pass" : "fail"}">${summary}</span>`;
  } else {
    console.log(summary);
    if (failed > 0) {
      process.exitCode = 1;
    }
  }
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#039;",
  })[char]);
}

function user(id, username, followersCount = 0, verified = false) {
  return {
    id,
    username,
    name: username,
    verified,
    public_metrics: {
      followers_count: followersCount,
      following_count: 100,
    },
  };
}

equal(normalizeHandle("@ElonMusk"), "elonmusk", "normalizes @ handles");
equal(normalizeHandle("https://x.com/karpathy?lang=en"), "karpathy", "normalizes X URLs");
equal(formatHandle("LEVELSIO"), "@levelsio", "formats display handles");

const normalized = normalizeUser(user("1", "@Alpha", 123, true));
equal(normalized.username, "alpha", "normalizes API users");
equal(normalized.publicMetrics.followersCount, 123, "normalizes public metrics");
equal(normalized.verified, true, "normalizes verification");

const users = uniqueUsers([user("1", "alpha"), user("1", "alpha_dup"), user("2", "beta")]);
equal(users.length, 2, "deduplicates users by id");

const following = [
  user("1", "mutual_one", 1000),
  user("2", "mutual_two", 2000),
  user("3", "already_followed", 3000),
  user("4", "not_mutual", 4000),
];
const followers = [
  user("1", "mutual_one", 1000),
  user("2", "mutual_two", 2000),
  user("5", "outside_follower", 5000),
];
const mutuals = getMutualUsers(following, followers);
equal(mutuals.length, 2, "finds follow-back mutuals");

const result = rankDiscoveredAccounts({
  viewer: user("viewer", "me"),
  following,
  followers,
  sourceFollows: [
    {
      source: user("1", "mutual_one", 1000),
      following: [
        user("10", "best_candidate", 120000, true),
        user("11", "second_candidate", 2000),
        user("3", "already_followed", 3000),
      ],
    },
    {
      source: user("2", "mutual_two", 2000),
      following: [
        user("10", "best_candidate", 120000, true),
        user("12", "single_source", 999999),
      ],
    },
  ],
}, {
  minMutuals: 1,
  limit: 10,
});

equal(result.stats.followingCount, 4, "counts viewer following");
equal(result.stats.followersCount, 3, "counts viewer followers");
equal(result.stats.mutualCount, 2, "counts follow-back mutuals");
equal(result.stats.scannedMutuals, 2, "counts scanned mutual sources");
equal(result.stats.discoveredCandidates, 3, "excludes viewer-followed accounts from discovery");
equal(result.recommendations[0].username, "best_candidate", "sorts by mutual count first");
equal(result.recommendations[0].mutualCount, 2, "counts candidate mutual source overlap");

const strictResult = rankDiscoveredAccounts({
  viewer: user("viewer", "me"),
  following,
  followers,
  sourceFollows: [
    {
      source: user("4", "not_mutual", 4000),
      following: [user("13", "ignored_candidate", 100000)],
    },
  ],
}, {
  minMutuals: 1,
});
equal(strictResult.recommendations.length, 0, "ignores source accounts that are not mutuals");

const thresholdResult = rankDiscoveredAccounts({
  viewer: user("viewer", "me"),
  following,
  followers,
  sourceFollows: result.recommendations[0].mutuals.map((source) => ({
    source,
    following: [user("10", "best_candidate", 120000, true)],
  })),
}, {
  minMutuals: 2,
});
equal(thresholdResult.recommendations.length, 1, "applies minimum mutual threshold");

const demo = createDemoScan("@somsom786");
equal(demo.viewer.username, "somsom786", "demo scan uses requested handle");
assert(demo.recommendations.length > 0, "demo scan returns recommendations");

finish();
