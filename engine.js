(function () {

  if (window.jQuery) delete window.jQuery;
  const taskOrder = [
    "WATCH_VIDEO",
    "WATCH_VIDEO_ON_MOBILE",
    "PLAY_ON_DESKTOP",
    "PLAY_ON_DESKTOP_V2",
    "STREAM_ON_DESKTOP",
    "PLAY_ACTIVITY",
  ];
  const skipConsoles = new Set(["PLAY_ON_XBOX", "PLAY_ON_PLAYSTATION"]);
  const supportedKinds = new Set([
    "WATCH_VIDEO",
    "WATCH_VIDEO_ON_MOBILE",
    "PLAY_ON_DESKTOP",
    "PLAY_ON_DESKTOP_V2",
    "STREAM_ON_DESKTOP",
    "PLAY_ACTIVITY",
  ]);

  const meta = {
    config(q) {
      return q.config || {};
    },
    user(q) {
      return q.userStatus || q.user_status || {};
    },
    tasks(config) {
      return config.taskConfig || config.taskConfigV2 || config.task_config || {};
    },
    expires(config) {
      return config.expiresAt || config.expires_at;
    },
    title(q) {
      const c = meta.config(q);
      const m = c.messages || {};
      const t =
        m.questName ||
        m.quest_name ||
        m.game_title ||
        m.title ||
        c.application?.name ||
        "";
      return String(t || "Quest").trim() || "Quest";
    },
    rewardPlatforms(q) {
      const c = meta.config(q);
      const rc = c.rewardsConfig || c.rewards_config || {};
      const rewards = Array.isArray(rc.rewards) ? rc.rewards : [];
      const out = [];
      for (const r of rewards) {
        const arr = r?.platforms;
        if (!Array.isArray(arr)) continue;
        for (const p of arr) {
          if (typeof p === "number" || typeof p === "string") out.push(p);
        }
      }
      return Array.from(new Set(out));
    },
    orbFromReward(r) {
      if (!r || typeof r !== "object") return 0;
      const msg = r.messages || {};
      const nameRaw = msg.name || msg.name_with_article || "";
      const name = String(nameRaw).toLowerCase();
      const blob = JSON.stringify(r).toLowerCase();
      const n = Number(r.amount ?? r.quantity ?? r.count ?? 0);
      const isOrbish =
        name.includes("discord orb") ||
        (name.includes("orb") && name.includes("discord")) ||
        /\borbs?\s*\(\s*\d+\s*\)/i.test(nameRaw) ||
        blob.includes("discord orb") ||
        String(r.sku_id || r.skuId || "").toLowerCase().includes("orb");
      const notDecoration =
        !name.includes("avatar decoration") &&
        !name.includes("decoration") &&
        !name.includes("profile effect");
      if (n > 0 && isOrbish && notDecoration) return n;
      const parens = String(nameRaw).match(/\(\s*(\d+)\s*\)/);
      if (parens && /orb/i.test(nameRaw)) return parseInt(parens[1], 10);
      const m2 = String(nameRaw).match(/(\d+)\s*discord\s*orbs?/i);
      if (m2) return parseInt(m2[1], 10);
      if (n > 0 && /reward.*orb|orb.*reward/i.test(blob) && notDecoration) return n;
      return 0;
    },
    orbsForQuest(q) {
      try {
        const c = meta.config(q);
        const rc = c.rewardsConfig || c.rewards_config || {};
        let rewards = rc.rewards;
        if (!Array.isArray(rewards) || rewards.length === 0) {
          const rc2 = c.reward_config || c.rewardConfig;
          if (rc2?.rewards) rewards = rc2.rewards;
        }
        rewards = Array.isArray(rewards) ? rewards : [];
        let sum = 0;
        for (const r of rewards) sum += meta.orbFromReward(r);
        if (sum > 0) return sum;
        const extra = Number(c.reward?.orbs ?? c.reward?.orb_amount ?? 0);
        if (extra > 0) return extra;
        const blob = JSON.stringify(c);
        const re = /discord\s*orbs?\s*\(\s*(\d+)\s*\)/gi;
        let m;
        let fromText = 0;
        while ((m = re.exec(blob)) !== null) fromText += parseInt(m[1], 10);
        return fromText;
      } catch (e) {
        return 0;
      }
    },
    listed(q) {
      const st = meta.user(q);
      const c = meta.config(q);
      if (st.completedAt || st.completed_at) return false;
      const exp = meta.expires(c);
      if (exp && new Date(exp).getTime() < Date.now()) return false;
      const tks = meta.tasks(c).tasks || {};
      const key = pickTask(tks);
      return !!(key && supportedKinds.has(key));
    },
    enrolled(q) {
      const st = meta.user(q);
      const en = st.enrolledAt || st.enrolled_at;
      return !!en && !(st.completedAt || st.completed_at);
    },
    hubOpen(q) {
      const st = meta.user(q);
      if (st.completedAt || st.completed_at) return false;
      const c = meta.config(q);
      const exp = meta.expires(c);
      if (exp && new Date(exp).getTime() < Date.now()) return false;
      return true;
    },
  };

  function pickTask(tasks) {
    if (!tasks || !Object.keys(tasks).length) return null;
    const keys = Object.keys(tasks);
    const pool = keys.filter((k) => !skipConsoles.has(k));
    const use = pool.length ? pool : keys;
    for (const p of taskOrder) {
      if (use.includes(p)) return p;
    }
    return null;
  }

  function netJson(res) {
    const b = res?.body ?? res?.data ?? res;
    if (b == null) return {};
    if (typeof b === "string") {
      try {
        return JSON.parse(b);
      } catch (e) {
        return {};
      }
    }
    return b;
  }

  function bootstrap() {
    const unwrap = (exp) => {
      if (!exp) return null;
      if (exp.__esModule && exp.default !== undefined) return exp.default;
      return exp;
    };
    const wpMarker = [[Symbol("QuestBypass")], {}, (r) => r];
    const wpReq = window.webpackChunkdiscord_app?.push(wpMarker);
    window.webpackChunkdiscord_app?.pop();
    const modules = wpReq?.c || {};
    const resolve = (filter) => {
      for (const m of Object.values(modules)) {
        if (m?.exports && filter(m.exports)) return m.exports;
        const u = unwrap(m?.exports);
        if (u && filter(u)) return m.exports;
      }
      return null;
    };
    const walk = () => {
      const out = [];
      for (const m of Object.values(modules)) {
        const raw = m?.exports;
        if (!raw) continue;
        out.push(raw);
        const u = unwrap(raw);
        if (u && u !== raw) out.push(u);
      }
      const extra = [];
      for (const ex of out) {
        if (!ex || typeof ex !== "object") continue;
        for (const k of Object.keys(ex).slice(0, 50)) {
          try {
            const sub = ex[k];
            if (sub && typeof sub === "object") extra.push(sub);
          } catch (e) {}
        }
      }
      return out.concat(extra);
    };
    const questsStore = () => {
      const legacy =
        resolve((m) => m?.A?.__proto__?.getQuest)?.A ||
        resolve((m) => m?.A?.proto?.getQuest)?.A;
      let best = legacy && legacy.quests ? legacy : null;
      let bestSize = best?.quests instanceof Map ? best.quests.size : best?.quests?.size ?? 0;
      for (const ex of walk()) {
        if (typeof ex.getQuest !== "function") continue;
        const q = ex.quests;
        if (!q) continue;
        const mapLike =
          q instanceof Map || (typeof q.values === "function" && typeof q.get === "function");
        if (!mapLike) continue;
        const sz = q instanceof Map ? q.size : 0;
        if (sz >= bestSize) {
          bestSize = sz;
          best = ex;
        }
      }
      return best;
    };
    const http = () => {
      const legacy = resolve((m) => m?.Bo?.get)?.Bo;
      if (legacy && typeof legacy.post === "function" && typeof legacy.get === "function")
        return legacy;
      let best = null;
      for (const ex of walk()) {
        if (typeof ex.post !== "function" || typeof ex.get !== "function") continue;
        const ps = String(ex.post);
        if (ps.length < 80 || ps.length > 20000) continue;
        if (!ps.includes("url")) continue;
        if (!ps.includes("body") && !ps.includes("json") && !ps.includes("query")) continue;
        if (!ps.includes("discord") && !ps.includes("/api") && !ps.includes("fetch")) continue;
        if (typeof ex.put === "function" || typeof ex.patch === "function" || typeof ex.del === "function")
          return ex;
        best = ex;
      }
      return best;
    };
    const dispatcher = () => {
      const legacy =
        resolve((m) => m?.h?.__proto__?.flushWaitQueue)?.h ||
        resolve((m) => m?.h?.proto?.flushWaitQueue)?.h;
      if (
        legacy &&
        typeof legacy.subscribe === "function" &&
        typeof legacy.dispatch === "function"
      )
        return legacy;
      for (const ex of walk()) {
        if (
          typeof ex.subscribe === "function" &&
          typeof ex.unsubscribe === "function" &&
          typeof ex.dispatch === "function"
        ) {
          const s = String(ex.subscribe);
          if (s.length > 50 && s.length < 10000) return ex;
        }
      }
      return null;
    };
    const runningGames = () => {
      const legacy = resolve((m) => m?.Ay?.getRunningGames)?.Ay;
      if (legacy && typeof legacy.getRunningGames === "function") return legacy;
      for (const ex of walk()) {
        if (typeof ex.getRunningGames === "function" && typeof ex.getGameForPID === "function")
          return ex;
      }
      return null;
    };
    const streaming = () => {
      const legacy =
        resolve((m) => m?.A?.__proto__?.getStreamerActiveStreamMetadata)?.A ||
        resolve((m) => m?.A?.proto?.getStreamerActiveStreamMetadata)?.A;
      if (legacy && typeof legacy.getStreamerActiveStreamMetadata === "function") return legacy;
      for (const ex of walk()) {
        if (typeof ex.getStreamerActiveStreamMetadata === "function") return ex;
      }
      return null;
    };
    const guildChannels = () => {
      const legacy = resolve((m) => m?.Ay?.getSFWDefaultChannel)?.Ay;
      if (legacy && typeof legacy.getAllGuilds === "function") return legacy;
      for (const ex of walk()) {
        if (typeof ex.getAllGuilds === "function" && typeof ex.getSFWDefaultChannel === "function")
          return ex;
      }
      return null;
    };
    const channels = () => {
      const a =
        resolve((m) => typeof m?.getSortedPrivateChannels === "function") ||
        resolve((m) => m?.A?.__proto__?.getSortedPrivateChannels)?.A ||
        resolve((m) => m?.A?.__proto__?.getAllThreadsForParent)?.A ||
        resolve((m) => m?.A?.proto?.getAllThreadsForParent)?.A;
      if (a && typeof a.getSortedPrivateChannels === "function") return a;
      for (const ex of walk()) {
        if (typeof ex.getSortedPrivateChannels === "function") return ex;
      }
      return null;
    };
    const userStore = () => {
      const u = resolve((m) => typeof m?.getCurrentUser === "function");
      if (u) return unwrap(u) || u;
      for (const ex of walk()) {
        if (typeof ex.getCurrentUser === "function") return ex;
      }
      return null;
    };
    const discord = {
      Streaming: streaming(),
      RunningGames: runningGames(),
      Quests: questsStore(),
      Channels: channels(),
      GuildChannels: guildChannels(),
      Dispatcher: dispatcher(),
      Net: http(),
      UserStore: userStore(),
    };
    return { modules, walk, discord };
  }

  const { modules, walk, discord } = bootstrap();

  window.__dqDebug = {
    webpackModules: Object.keys(modules).length,
    hasChunk: !!window.webpackChunkdiscord_app,
    questMapSize: discord.Quests?.quests instanceof Map ? discord.Quests.quests.size : -1,
    Quests: !!discord.Quests,
    Net: !!discord.Net,
    Dispatcher: !!discord.Dispatcher,
    RunningGames: !!discord.RunningGames,
    Streaming: !!discord.Streaming,
    GuildChannels: !!discord.GuildChannels,
    Channels: !!discord.Channels,
    UserStore: !!discord.UserStore,
  };

  const patch = (o) => Object.assign(window.__dqState, o);

  async function accountOrbBalance(preBody) {
    const knownFirst = (body) => {
      if (!body || typeof body !== "object") return null;
      const paths = [
        body.orb_balance,
        body.orbs,
        body.orbBalance,
        body.user_quest_status?.orb_balance,
        body.user_quest_status?.orbs,
        body.user_quest_status?.orbBalance,
        body.quest_user_status?.orb_balance,
        body.quest_user_status?.orbs,
        body.user?.orb_balance,
        body.user?.orbs,
        body.profile?.orb_balance,
        body.profile?.orbs,
        body.collectibles?.orb_balance,
        body.metadata?.orb_balance,
      ];
      for (const p of paths) {
        if (typeof p === "number" && p >= 0) return p;
      }
      return null;
    };
    const scanDeep = (obj, depth) => {
      if (depth === undefined) depth = 0;
      if (depth > 14 || !obj || typeof obj !== "object") return null;
      for (const [k, v] of Object.entries(obj)) {
        const kl = k.toLowerCase();
        if (typeof v === "number" && v >= 0 && Number.isFinite(v)) {
          if (
            kl === "orbs" ||
            kl === "orb_balance" ||
            kl === "orb_count" ||
            kl === "discord_orbs" ||
            kl === "quest_orb_balance" ||
            (kl.includes("orb") &&
              (kl.includes("balance") || kl.includes("count") || kl.includes("total")))
          )
            return v;
        }
        if (typeof v === "object" && v !== null) {
          const x = scanDeep(v, depth + 1);
          if (x != null) return x;
        }
      }
      return null;
    };
    const fromBody = (body) => knownFirst(body) || scanDeep(body);
    if (preBody && typeof preBody === "object") {
      const x = fromBody(preBody);
      if (x != null) return x;
    }
    const urls = [
      "/quests/@me",
      "/api/v9/quests/@me",
      "/users/@me",
      "/api/v9/users/@me",
      "/users/@me/profile",
      "/api/v9/users/@me/profile",
    ];
    for (const url of urls) {
      try {
        const res = await discord.Net.get({ url });
        const body = netJson(res);
        const x = fromBody(body);
        if (x != null) return x;
      } catch (e) {}
    }
    return null;
  }

  async function loadQuests() {
    if (!discord.Net) return [];
    for (const path of ["/quests/@me", "/api/v9/quests/@me"]) {
      try {
        const res = await discord.Net.get({ url: path });
        const body = netJson(res);
        if (Array.isArray(body.quests) && body.quests.length > 0) {
          return body.quests.map((raw) => ({
            id: raw.id,
            config: raw.config || {},
            userStatus: raw.user_status || raw.userStatus || {},
          }));
        }
      } catch (e) {}
    }
    return [];
  }

  async function enrollDesktop(runner) {
    const list = await loadQuests();
    const allowed = new Set([...Object.values(runner.kinds), "PLAY_ON_DESKTOP_V2"]);
    for (const q of list) {
      if (!meta.hubOpen(q)) continue;
      const st = meta.user(q);
      if (st.enrolledAt || st.enrolled_at) continue;
      const tc = meta.tasks(meta.config(q)).tasks || {};
      const pk = pickTask(tc);
      if (!pk || skipConsoles.has(pk)) continue;
      if (!allowed.has(pk)) continue;
      try {
        await discord.Net.post({ url: `/quests/${q.id}/enroll`, body: { location: 1 } });
        runner.log(`Auto-accepted: ${meta.title(q)}`);
      } catch (e) {
        const msg = e?.body?.message || e?.message || String(e);
        runner.log(`Enroll skipped (${q.id}): ${msg}`);
      }
      await runner.sleep(0.35);
    }
  }

  window.__dqState = {
    account: "",
    menuQuests: 0,
    orbs: 0,
    phase: "idle",
    total: 0,
    current: 0,
    completed: 0,
    progCur: 0,
    progTgt: 0,
    lastMsg: "",
    err: null,
    finishedReason: null,
  };

  class Runner {
    constructor() {
      this.isDesktop = typeof DiscordNative !== "undefined";
      this.kinds = {
        VIDEO: "WATCH_VIDEO",
        DESKTOP: "PLAY_ON_DESKTOP",
        STREAM: "STREAM_ON_DESKTOP",
        ACTIVITY: "PLAY_ACTIVITY",
        MOBILE: "WATCH_VIDEO_ON_MOBILE",
      };
    }

    log(msg, ...args) {
      console.log(
        `%c[QuestEngine] ${msg}`,
        "color: #5865F2; font-weight: bold; background: #2f3136; padding: 2px 5px; border-radius: 4px;",
        ...args
      );
      patch({ lastMsg: String(msg) });
    }

    sleep(s) {
      return new Promise((r) => setTimeout(r, s * 1000));
    }

    async start() {
      this.log("Initializing sequence...");
      this.log("Auto-accepting supported quests...");
      await enrollDesktop(this);
      await this.sleep(2);
      let list = await loadQuests();
      if (list.length === 0) {
        await this.sleep(1.5);
        list = await loadQuests();
      }
      const kindVals = Object.values(this.kinds);
      const supportedType = (t) => kindVals.includes(t) || t === "PLAY_ON_DESKTOP_V2";
      if (list.length === 0 && discord.Quests?.quests) {
        try {
          list = [...discord.Quests.quests.values()];
        } catch (e) {}
      }
      const pending = list.filter((q) => {
        const st = meta.user(q);
        const c = meta.config(q);
        const en = st?.enrolledAt || st?.enrolled_at;
        const enrolled = !!(
          en &&
          !st?.completedAt &&
          !st?.completed_at
        );
        const exp = meta.expires(c);
        const validTime = !exp || new Date(exp).getTime() > Date.now();
        const tks = meta.tasks(c).tasks || {};
        const supported = Object.keys(tks).some((k) => supportedType(k));
        return enrolled && validTime && supported;
      });
      patch({
        total: pending.length,
        current: 0,
        completed: 0,
        finishedReason: null,
      });
      if (pending.length === 0) {
        this.log("No actionable quests detected.");
        patch({ phase: "done", finishedReason: "no_enrolled" });
        return;
      }
      this.log(`Found ${pending.length} quests. Beginning operations.`);
      for (let i = 0; i < pending.length; i++) {
        const quest = pending[i];
        patch({ current: i + 1 });
        await this.runQuest(quest);
        patch({ completed: i + 1 });
      }
      this.log("All tasks executed successfully.");
      patch({ phase: "done", finishedReason: "completed" });
    }

    async runQuest(quest) {
      const c = meta.config(quest);
      const tconf = meta.tasks(c);
      const kindVals = Object.values(this.kinds);
      const taskName = Object.keys(tconf.tasks || {}).find(
        (k) => kindVals.includes(k) || k === "PLAY_ON_DESKTOP_V2"
      );
      if (!taskName) {
        this.log("Skipping: no supported task type.");
        return;
      }
      const goal = tconf.tasks[taskName].target;
      const messages = c.messages || {};
      const title = messages.questName || messages.quest_name || "Quest";
      const us = meta.user(quest);
      const prog = us.progress || {};
      const progress = prog[taskName]?.value ?? prog[taskName] ?? 0;
      this.log(`Target: "${title}" | Mode: ${taskName}`);
      patch({ progCur: Math.floor(progress), progTgt: goal });
      try {
        switch (taskName) {
          case this.kinds.VIDEO:
          case this.kinds.MOBILE:
            await this.playVideo(quest, progress, goal);
            break;
          case this.kinds.DESKTOP:
          case "PLAY_ON_DESKTOP_V2":
            await this.fakeGame(
              quest,
              c.application.id,
              c.application.name,
              goal,
              progress
            );
            break;
          case this.kinds.STREAM:
            await this.fakeStream(
              quest,
              c.application.id,
              c.application.name,
              goal,
              progress
            );
            break;
          case this.kinds.ACTIVITY:
            await this.voiceLoop(quest, goal);
            break;
          default:
            this.log(`Unsupported task: ${taskName}`);
        }
        await this.claim(quest, title);
      } catch (err) {
        this.log(`Error encountered: ${err?.message || err}`);
        patch({ err: String(err?.message || err) });
      }
    }

    async claim(quest, title) {
      const qid = quest.id;
      const platforms = meta.rewardPlatforms(quest);
      const payloads = [{ location: 1 }, { location: 0 }, {}];
      for (const p of platforms) {
        payloads.push({ location: 1, platform: p });
        payloads.push({ location: 1, platform: String(p) });
      }
      const tried = new Set();
      for (const body of payloads) {
        const key = JSON.stringify(body);
        if (tried.has(key)) continue;
        tried.add(key);
        try {
          const res = await discord.Net.post({
            url: `/quests/${qid}/claim-reward`,
            body,
          });
          const rb = netJson(res);
          if (!Array.isArray(rb?.errors) || rb.errors.length === 0) {
            this.log(`Reward claimed: ${title}`);
            return true;
          }
        } catch (e) {}
      }
      this.log(`Reward claim skipped: ${title}`);
      return false;
    }

    async playVideo(quest, current, max) {
      const us = meta.user(quest);
      const start = new Date(us.enrolledAt || us.enrolled_at || Date.now()).getTime();
      this.log("Simulating playback...");
      while (current < max) {
        const realTimeElapsed = (Date.now() - start) / 1000;
        const limit = realTimeElapsed + 10;
        if (current >= limit) {
          await this.sleep(1);
          continue;
        }
        const next = Math.min(max, current + 5 + Math.random() * 5);
        await discord.Net.post({
          url: `/quests/${quest.id}/video-progress`,
          body: { timestamp: next },
        });
        current = next;
        patch({ progCur: Math.floor(current), progTgt: max });
        if (current >= max) break;
        const percent = Math.floor((current / max) * 100);
        this.log(`Progress: ${Math.floor(current)}/${max} (${percent}%)`);
        await this.sleep(Math.random() * 1 + 1);
      }
      await discord.Net.post({
        url: `/quests/${quest.id}/video-progress`,
        body: { timestamp: max },
      });
      patch({ progCur: max, progTgt: max });
      this.log("Video sequence finalized.");
    }

    async fakeGame(quest, appId, appName, max, current) {
      if (!this.isDesktop) {
        this.log("Error: Desktop Client Environment Required.");
        return;
      }
      const appReq = await discord.Net.get({
        url: `/applications/public?application_ids=${appId}`,
      });
      const appData = appReq.body[0];
      const execName =
        appData.executables?.find((x) => x.os === "win32")?.name?.replace(">", "") ??
        appData.name.replace(/[^a-zA-Z0-9]/g, "");
      const pid = Math.floor(Math.random() * 20000) + 4000;
      const fake = {
        cmdLine: `C:\\Program Files\\${appName}\\${execName}`,
        exeName: execName,
        exePath: `c:/program files/${appName.toLowerCase()}/${execName}`,
        hidden: false,
        isLauncher: false,
        id: appId,
        name: appName,
        pid: pid,
        pidPath: [pid],
        processName: appName,
        start: Date.now(),
      };
      const origGames = discord.RunningGames.getRunningGames;
      const origPid = discord.RunningGames.getGameForPID;
      discord.RunningGames.getRunningGames = () => [fake];
      discord.RunningGames.getGameForPID = (p) => (p === pid ? fake : null);
      discord.Dispatcher.dispatch({
        type: "RUNNING_GAMES_CHANGE",
        removed: [],
        added: [fake],
        games: [fake],
      });
      this.log(`Emulating: ${appName}.`);
      const tcGame = meta.tasks(meta.config(quest)).tasks || {};
      const tn =
        Object.keys(tcGame).find(
          (k) => k === "PLAY_ON_DESKTOP_V2" || k === "PLAY_ON_DESKTOP"
        ) || "PLAY_ON_DESKTOP";
      await this.waitProgress(quest, tn, max);
      discord.RunningGames.getRunningGames = origGames;
      discord.RunningGames.getGameForPID = origPid;
      discord.Dispatcher.dispatch({
        type: "RUNNING_GAMES_CHANGE",
        removed: [fake],
        added: [],
        games: [],
      });
    }

    async fakeStream(quest, appId, appName, max, current) {
      if (!this.isDesktop) {
        this.log("Error: Stream tasks require Desktop Client.");
        return;
      }
      const orig = discord.Streaming.getStreamerActiveStreamMetadata;
      discord.Streaming.getStreamerActiveStreamMetadata = () => ({
        id: appId,
        pid: Math.floor(Math.random() * 10000),
        sourceName: null,
      });
      this.log(`Streaming: ${appName}. (Requires voice channel connection)`);
      await this.waitProgress(quest, this.kinds.STREAM, max);
      discord.Streaming.getStreamerActiveStreamMetadata = orig;
    }

    async voiceLoop(quest, max) {
      this.log("Attempting to connect to voice channel...");
      let targetId = null;
      try {
        if (discord.Channels?.getSortedPrivateChannels) {
          const privateCh = discord.Channels.getSortedPrivateChannels()[0];
          targetId = privateCh?.id;
        }
      } catch (e) {}
      if (!targetId) {
        const guilds = Object.values(discord.GuildChannels.getAllGuilds());
        const activeGuild = guilds.find((g) => g.VOCAL.length > 0);
        if (activeGuild) targetId = activeGuild.VOCAL[0].channel.id;
      }
      if (!targetId) {
        this.log("Failed: No safe voice channel found.");
        return;
      }
      const key = `call:${targetId}:1`;
      let current = 0;
      while (current < max) {
        const percent = Math.floor((current / max) * 100);
        this.log(`Heartbeat: ${Math.floor(current)}/${max} (${percent}%)`);
        patch({ progCur: Math.floor(current), progTgt: max });
        const res = await discord.Net.post({
          url: `/quests/${quest.id}/heartbeat`,
          body: { stream_key: key, terminal: false },
        });
        const body = res.body || {};
        current = body.progress?.PLAY_ACTIVITY?.value ?? current;
        await this.sleep(20);
        if (current >= max) {
          await discord.Net.post({
            url: `/quests/${quest.id}/heartbeat`,
            body: { stream_key: key, terminal: true },
          });
          break;
        }
      }
      patch({ progCur: max, progTgt: max });
    }

    waitProgress(quest, taskType, target) {
      return new Promise((resolve) => {
        const onHb = (data) => {
          const dus = data.userStatus || data.user_status || {};
          const cfg = meta.config(quest);
          const v1 = cfg.configVersion === 1 || cfg.config_version === 1;
          const val = v1
            ? dus.streamProgressSeconds ?? dus.stream_progress_seconds
            : dus.progress?.[taskType]?.value;
          const cleanVal = Math.floor(val || 0);
          const percent = Math.floor((cleanVal / target) * 100);
          this.log(`Progress: ${cleanVal}/${target} (${percent}%)`);
          patch({ progCur: cleanVal, progTgt: target });
          if (cleanVal >= target) {
            discord.Dispatcher.unsubscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onHb);
            resolve();
          }
        };
        discord.Dispatcher.subscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onHb);
      });
    }
  }

  async function snapshot() {
    if (!discord.Net) {
      return { ok: false, reason: "Net module not found" };
    }
    const norm = (raw) => ({
      id: raw.id,
      config: raw.config || {},
      userStatus: raw.user_status || raw.userStatus || {},
    });
    let quests = [];
    let source = "none";
    let lastBody = null;
    for (const path of ["/quests/@me", "/api/v9/quests/@me"]) {
      try {
        const res = await discord.Net.get({ url: path });
        const body = netJson(res);
        lastBody = body;
        const arr = body.quests;
        if (Array.isArray(arr) && arr.length > 0) {
          quests = arr.map(norm);
          source = "api";
          break;
        }
      } catch (e) {
        if (window.__dqDebug) window.__dqDebug.questsApiError = String(e?.message || e);
      }
    }
    if (quests.length === 0 && discord.Quests?.quests) {
      try {
        quests = [...discord.Quests.quests.values()];
        source = "store";
      } catch (e) {}
    }
    const hub = quests.filter(meta.hubOpen);
    let orbsPotential = 0;
    for (const q of hub) orbsPotential += meta.orbsForQuest(q);
    const listed = hub.filter(meta.listed);
    const ready = listed.filter(meta.enrolled);
    const account = (() => {
      const tried = new Set();
      const fromUser = (u) => {
        if (!u || typeof u !== "object" || !u.id) return null;
        return (
          u.globalName ||
          u.global_name ||
          u.displayName ||
          u.display_name ||
          u.username ||
          null
        );
      };
      const fromMod = (mod) => {
        if (!mod || tried.has(mod)) return null;
        tried.add(mod);
        try {
          if (typeof mod.getCurrentUser === "function") return fromUser(mod.getCurrentUser());
          if (mod.default && typeof mod.default.getCurrentUser === "function")
            return fromUser(mod.default.getCurrentUser());
        } catch (e) {}
        return null;
      };
      let name = fromMod(discord.UserStore);
      if (name) return name;
      for (const ex of walk()) {
        name = fromMod(ex);
        if (name) return name;
      }
      return "Unknown";
    })();
    let accountOrbs = null;
    try {
      accountOrbs = await accountOrbBalance(lastBody);
    } catch (e) {}
    if (accountOrbs == null) {
      try {
        for (const ex of walk()) {
          if (typeof ex.getOrbBalance === "function") {
            const v = ex.getOrbBalance();
            if (typeof v === "number" && v >= 0) {
              accountOrbs = v;
              break;
            }
          }
          if (ex && typeof ex === "object" && typeof ex.orbBalance === "number") {
            accountOrbs = ex.orbBalance;
            break;
          }
        }
      } catch (e) {}
    }
    const questNames = hub.map((q) => meta.title(q));
    if (window.__dqDebug) window.__dqDebug.questSnapshotSource = source;
    patch({
      account,
      menuQuests: hub.length,
      orbs: orbsPotential,
    });
    return {
      ok: true,
      account,
      accountOrbs,
      questCount: hub.length,
      questNames,
      questNamesLine: questNames.join(", "),
      orbs: orbsPotential,
      enrolledForRun: ready.length,
      source,
    };
  }

  window.__DQ = {
    ready: !!discord.Net,
    collectMenuSnapshot: snapshot,
    beginRun() {
      if (!discord.Net) {
        patch({
          err: "Нет HTTP-клиента (Net) для квестов",
          phase: "done",
          finishedReason: "error",
        });
        return false;
      }
      patch({
        phase: "run",
        completed: 0,
        err: null,
        finishedReason: null,
      });
      const runner = new Runner();
      runner.start().catch((e) =>
        patch({
          phase: "done",
          finishedReason: "error",
          err: String(e?.message || e),
        })
      );
      return true;
    },
  };
})();