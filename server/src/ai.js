import { config, getAiProviderName } from './config.js';

// Deterministic safety filter (runs with zero latency and never depends on external API)
const ABUSIVE_PATTERNS = [
  /\b(fuck|fucking|fucker|shit|bullshit|bitch|bastard|asshole|dickhead|cunt|slut|whore)\b/i,
  /\b(madarchod|behenchod|bhosdike|chutiya|gaandu|harami|randi|lodu)\b/i,
  /\b(nigger|faggot|retard|kike|spic|chink)\b/i,
  /\b(kill yourself|kys|go die|i will kill you|rape|terrorist attack|bomb the)\b/i,
  /\b(scam link|free money click|buy crypto now|telegram\.me\/|bit\.ly\/)\b/i,
];

// Questions that ask for information NOT contained in stored ball-by-ball data
const UNSUPPORTED_PATTERNS = [
  /\b(weather|rain|humidity|temperature|wind|forecast|pitch temperature|dew)\b/i,
  /\b(salary|contract|net worth|age|birthday|born|wife|girlfriend|height|instagram|twitter)\b/i,
  /\b(ticket|price|seat|parking|crowd size|attendance|capacity|tv channel|broadcast|streaming)\b/i,
  /\b(who will win|predict the winner|win probability|odds|betting|dream11|fantasy tip|next ball)\b/i,
  /\b(world cup|1983|2007|2011|2023|career average|test match|odi record|all-time|history of)\b/i,
  /\b(umpire|referee|coach|owner|sponsor|president|prime minister|capital of|recipe|code|python)\b/i,
];

async function callLlm(systemPrompt, userPrompt, { timeoutMs = 4000, maxTokens = 160 } = {}) {
  const provider = getAiProviderName();
  if (provider === 'grounded-local') return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.geminiModel}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens },
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      return text ? { text, source: 'gemini' } : null;
    }

    const endpoint =
      provider === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://openrouter.ai/api/v1/chat/completions';
    const apiKey = provider === 'groq' ? config.groqApiKey : config.openrouterApiKey;
    const model = provider === 'groq' ? config.groqModel : config.openrouterModel;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    return text ? { text, source: provider } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// M5: Chat Moderation
// ---------------------------------------------------------------------------
export async function moderateChatMessage(text) {
  const clean = String(text || '').trim();
  if (!clean) {
    return { allowed: false, reason: 'Empty message', source: 'validator' };
  }

  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(clean)) {
      return {
        allowed: false,
        reason: 'Message violates community guidelines (abusive, hateful, or harmful language).',
        source: 'policy-filter',
      };
    }
  }

  // Detect excessive shouting/spam (repeated characters 10+ times)
  if (/(.)\1{9,}/.test(clean)) {
    return {
      allowed: false,
      reason: 'Message flagged as spam (excessive repeated characters).',
      source: 'policy-filter',
    };
  }

  // Optional LLM moderation layer if configured
  if (getAiProviderName() !== 'grounded-local') {
    const llm = await callLlm(
      'You are a strict cricket fan chat moderator. Reply ONLY with "ALLOW" or "BLOCK: <short reason>". Block harassment, slurs, profanity, threats, hate speech, sexual content, or spam.',
      `Message: "${clean}"`,
      { timeoutMs: 2500, maxTokens: 40 },
    );
    if (llm?.text) {
      if (/^BLOCK\b/i.test(llm.text)) {
        return {
          allowed: false,
          reason: llm.text.replace(/^BLOCK\s*:?\s*/i, '') || 'Flagged by AI moderation',
          source: llm.source,
        };
      }
      return { allowed: true, reason: null, source: llm.source };
    }
  }

  return { allowed: true, reason: null, source: 'policy-filter' };
}

// ---------------------------------------------------------------------------
// M6(a): One-line AI Ball Commentary (grounded strictly in ball data)
// ---------------------------------------------------------------------------
function deterministicCommentary(ball, scorecard) {
  const { bowler, striker, overBall, batterRuns, extraType, isWicket, wicketKind, totalRuns } = ball;
  const score = `${scorecard.runs}/${scorecard.wickets}`;

  if (isWicket) {
    const how =
      wicketKind === 'caught'
        ? 'holes out safely'
        : wicketKind === 'lbw'
          ? 'is trapped plumb in front'
          : wicketKind === 'stumped'
            ? 'is beaten in flight and stumped'
            : wicketKind === 'run out'
              ? 'is caught short of the crease'
              : 'sees the stumps rattled';
    return `WICKET! ${overBall} ${bowler} to ${striker} — ${striker} ${how}! ${scorecard.battingTeam} now ${score}.`;
  }
  if (extraType === 'WD') {
    return `${overBall} ${bowler} sprays it down the leg side — wide called, ${totalRuns} extra run added (${score}).`;
  }
  if (extraType === 'NB') {
    return `${overBall} ${bowler} oversteps! No-ball called, ${totalRuns} run${totalRuns === 1 ? '' : 's'} added to the total (${score}).`;
  }
  if (batterRuns === 6) {
    return `SIX! ${overBall} ${striker} launches ${bowler} way back into the stands — massive maximum (${score}).`;
  }
  if (batterRuns === 4) {
    return `FOUR! ${overBall} ${striker} finds the gap cleanly off ${bowler} and races to the rope (${score}).`;
  }
  if (batterRuns === 3) {
    return `${overBall} Great running between the wickets by ${striker} off ${bowler}, picking up 3 runs (${score}).`;
  }
  if (batterRuns === 2) {
    return `${overBall} ${striker} works ${bowler} into the outfield for a brisk couple (${score}).`;
  }
  if (batterRuns === 1) {
    return `${overBall} ${striker} rotates strike with a neat single off ${bowler} (${score}).`;
  }
  return `${overBall} Dot ball — tidy delivery from ${bowler}, ${striker} defends solidly (${score}).`;
}

export async function generateBallCommentary(ball, scorecard) {
  const fallback = deterministicCommentary(ball, scorecard);
  if (getAiProviderName() === 'grounded-local') {
    return { commentary: fallback, source: 'grounded-local' };
  }

  const factJson = JSON.stringify({
    overBall: ball.overBall,
    bowler: ball.bowler,
    striker: ball.striker,
    battingTeam: ball.battingTeam,
    runsOnBall: ball.totalRuns,
    batterRuns: ball.batterRuns,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketKind: ball.wicketKind,
    teamScore: `${scorecard.runs}/${scorecard.wickets}`,
  });

  const llm = await callLlm(
    'You are a live cricket TV commentator. Write EXACTLY ONE energetic sentence of commentary using ONLY the JSON facts provided. Do not invent field positions, ball speeds, distances, or stats not in the JSON.',
    factJson,
    { timeoutMs: 3500, maxTokens: 70 },
  );

  if (llm?.text) {
    const oneLine = llm.text.replace(/\s+/g, ' ').trim();
    if (oneLine.length > 10 && oneLine.length <= 220) {
      return { commentary: oneLine, source: llm.source };
    }
  }
  return { commentary: fallback, source: 'grounded-local' };
}

// ---------------------------------------------------------------------------
// M6(b): Grounded "Ask the match" with numeric hallucination guardrails
// ---------------------------------------------------------------------------
function extractAllowedNumbers(snapshot) {
  const json = JSON.stringify(snapshot);
  const matches = json.match(/\b\d+(?:\.\d+)?\b/g) || [];
  const allowed = new Set(matches);
  // Also allow integer equivalents of decimals like "0.0" -> "0", and standard labels 1,2,4,6
  for (const m of matches) {
    if (m.includes('.')) {
      const [intPart] = m.split('.');
      allowed.add(intPart);
      allowed.add(String(Number(m)));
    }
  }
  allowed.add('0');
  allowed.add('1');
  allowed.add('2');
  allowed.add('3');
  allowed.add('4');
  allowed.add('5');
  allowed.add('6');
  return allowed;
}

function verifyNumbersGrounded(answerText, snapshot) {
  const allowed = extractAllowedNumbers(snapshot);
  const nums = answerText.match(/\b\d+(?:\.\d+)?\b/g) || [];
  for (const n of nums) {
    if (!allowed.has(n) && !allowed.has(String(Number(n)))) {
      return { ok: false, ungroundedNumber: n };
    }
  }
  return { ok: true };
}

function findMentionedPlayer(question, snapshot) {
  const q = question.toLowerCase();
  const names = new Set([
    ...snapshot.batters.map((b) => b.name),
    ...snapshot.bowlers.map((bw) => bw.name),
  ]);
  for (const full of names) {
    const lower = full.toLowerCase();
    const parts = lower.split(' ');
    const last = parts[parts.length - 1];
    if (q.includes(lower) || (last.length >= 4 && q.includes(last))) {
      return full;
    }
  }
  return null;
}

export function deterministicAnswer(question, snapshot) {
  const q = String(question || '').trim().toLowerCase();
  if (!q) {
    return {
      answer: 'Please ask a question about the live match — for example, "Who is the top scorer?" or "What is the current run rate?"',
      grounded: false,
      facts: [],
    };
  }

  for (const pattern of UNSUPPORTED_PATTERNS) {
    if (pattern.test(q)) {
      return {
        answer:
          "I can only answer questions from this match's stored ball-by-ball data (scores, overs, run rate, batters, bowlers, wickets, boundaries, and extras). I don't have external info like weather, player biographies, tickets, historical records, or future predictions.",
        grounded: false,
        refused: true,
        facts: [],
      };
    }
  }

  const cs = snapshot.currentScore;
  const ld = snapshot.leaders;

  if (!snapshot.totals.ballsBowled) {
    return {
      answer: `No balls have been bowled yet in ${snapshot.match.title}.`,
      grounded: true,
      facts: [],
    };
  }

  // Player-specific lookup
  const player = findMentionedPlayer(q, snapshot);
  if (player) {
    const bat = snapshot.batters.find((b) => b.name === player);
    const bowl = snapshot.bowlers.find((bw) => bw.name === player);
    const parts = [];
    if (bat) {
      parts.push(
        `${bat.name} batted for ${bat.team} and scored ${bat.runs} run${bat.runs === 1 ? '' : 's'} off ${bat.balls} ball${bat.balls === 1 ? '' : 's'} (${bat.fours} fours, ${bat.sixes} sixes, SR ${bat.strikeRate}, ${bat.dismissal}).`,
      );
    }
    if (bowl) {
      parts.push(
        `${bowl.name} bowled ${bowl.overs} over${bowl.overs === '1.0' ? '' : 's'} for ${bowl.team}, taking ${bowl.wickets} wicket${bowl.wickets === 1 ? '' : 's'} for ${bowl.runs} run${bowl.runs === 1 ? '' : 's'} (economy ${bowl.economy}).`,
      );
    }
    if (parts.length > 0) {
      return { answer: parts.join(' '), grounded: true, facts: parts };
    }
  }

  // Top scorer / most runs
  if (/\b(top scorer|highest scorer|most runs|leading scorer|best batter|best batsman|who scored the most)\b/.test(q)) {
    if (!ld.topScorer) {
      return { answer: 'No batting runs have been recorded yet.', grounded: true, facts: [] };
    }
    const t = ld.topScorer;
    const fact = `${t.name} (${t.team}): ${t.runs} off ${t.balls} balls, ${t.fours} fours, ${t.sixes} sixes, SR ${t.strikeRate}`;
    return {
      answer: `The top scorer so far is ${t.name} (${t.team}) with ${t.runs} runs off ${t.balls} balls (${t.fours} fours, ${t.sixes} sixes, strike rate ${t.strikeRate}, ${t.dismissal}).`,
      grounded: true,
      facts: [fact],
    };
  }

  // Top bowler / most wickets
  if (/\b(top bowler|best bowler|most wickets|leading wicket|highest wicket|who took the most)\b/.test(q)) {
    if (!ld.topBowler || ld.topBowler.wickets === 0) {
      return {
        answer: 'No bowler has taken a wicket yet in this match.',
        grounded: true,
        facts: [`Total wickets: ${snapshot.totals.wickets}`],
      };
    }
    const bw = ld.topBowler;
    const fact = `${bw.name} (${bw.team}): ${bw.wickets}/${bw.runs} in ${bw.overs} overs (econ ${bw.economy})`;
    return {
      answer: `The leading wicket-taker is ${bw.name} (${bw.team}) with ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} for ${bw.runs} runs in ${bw.overs} overs (economy ${bw.economy}).`,
      grounded: true,
      facts: [fact],
    };
  }

  // Economy
  if (/\beconomy|most economical\b/.test(q)) {
    if (!ld.bestEconomyBowler) {
      return {
        answer: 'No bowler has completed a full over yet, so economy comparisons are not available.',
        grounded: true,
        facts: [],
      };
    }
    const bw = ld.bestEconomyBowler;
    return {
      answer: `The most economical bowler (min 1 over) is ${bw.name} (${bw.team}) at ${bw.economy} runs per over (${bw.runs} runs in ${bw.overs} overs, ${bw.wickets} wickets).`,
      grounded: true,
      facts: [`${bw.name}: econ ${bw.economy}`],
    };
  }

  // Sixes / fours / boundaries
  if (/\b(most sixes|sixes|6s)\b/.test(q)) {
    if (snapshot.totals.sixes === 0 || !ld.topSixHitter) {
      return { answer: 'No sixes have been hit so far in this match.', grounded: true, facts: [] };
    }
    return {
      answer: `There have been ${snapshot.totals.sixes} sixes in total. ${ld.topSixHitter.name} leads with ${ld.topSixHitter.sixes} six${ld.topSixHitter.sixes === 1 ? '' : 'es'}.`,
      grounded: true,
      facts: [`Total sixes: ${snapshot.totals.sixes}`],
    };
  }
  if (/\b(most fours|fours|4s|boundaries)\b/.test(q)) {
    const total = snapshot.totals.fours + snapshot.totals.sixes;
    return {
      answer: `So far there are ${snapshot.totals.fours} fours and ${snapshot.totals.sixes} sixes (${total} total boundaries). ${ld.topFourHitter ? `${ld.topFourHitter.name} has the most fours (${ld.topFourHitter.fours}).` : ''}`.trim(),
      grounded: true,
      facts: [`4s: ${snapshot.totals.fours}`, `6s: ${snapshot.totals.sixes}`],
    };
  }

  // Extras
  if (/\b(extra|extras|wide|wides|no ball|no-ball)\b/.test(q)) {
    const inn = snapshot.currentScore.innings === 1 ? snapshot.innings1 : snapshot.innings2;
    return {
      answer: `In innings ${cs.innings}, ${cs.battingTeam} have ${inn.extras.total} extras (${inn.extras.wides} wides, ${inn.extras.noBalls} no-balls, ${inn.extras.byes} byes, ${inn.extras.legByes} leg-byes). Across the whole match there are ${snapshot.totals.extras} extras.`,
      grounded: true,
      facts: [`Extras: ${inn.extras.total}`],
    };
  }

  // Target / chase / required rate
  if (/\b(target|need|required|chase|chasing)\b/.test(q)) {
    if (cs.target === null) {
      return {
        answer: `The first innings is still in progress (${cs.battingTeam} ${cs.runs}/${cs.wickets} in ${cs.overs} overs), so a target has not been set yet.`,
        grounded: true,
        facts: [],
      };
    }
    return {
      answer: `The target is ${cs.target}. ${cs.battingTeam} are ${cs.runs}/${cs.wickets} in ${cs.overs} overs, needing ${cs.runsNeeded} runs from ${cs.ballsRemaining} balls (required run rate ${cs.requiredRunRate}).`,
      grounded: true,
      facts: [`Target: ${cs.target}`, `Needed: ${cs.runsNeeded} off ${cs.ballsRemaining}`],
    };
  }

  // Powerplay
  if (/\bpowerplay\b/.test(q)) {
    const inn = cs.innings === 1 ? snapshot.innings1 : snapshot.innings2;
    return {
      answer: `In the powerplay (overs 1-6) of innings ${cs.innings}, ${inn.battingTeam} scored ${inn.powerplayRuns}/${inn.powerplayWickets}.`,
      grounded: true,
      facts: [`Powerplay: ${inn.powerplayRuns}/${inn.powerplayWickets}`],
    };
  }

  // Last ball / last over / recent
  if (/\b(last ball|previous ball|latest ball|just happened)\b/.test(q) && snapshot.lastBall) {
    const lb = snapshot.lastBall;
    return {
      answer: `Last delivery (${lb.overBall}): ${lb.bowler} to ${lb.striker} — ${lb.isWicket ? `WICKET (${lb.wicketKind || 'out'})` : `${lb.runs} run${lb.runs === 1 ? '' : 's'} (${lb.label})`}.`,
      grounded: true,
      facts: [`seq #${lb.seq}: ${lb.label}`],
    };
  }
  if (/\b(last over|recent over|previous over)\b/.test(q) && snapshot.recentOvers.length > 0) {
    const ov = snapshot.recentOvers[snapshot.recentOvers.length - 1];
    return {
      answer: `Over ${ov.over} (bowled by ${ov.bowler}) went for ${ov.runs} runs and ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'}: ${ov.balls.join(' ')}.`,
      grounded: true,
      facts: [`Over ${ov.over}: ${ov.runs} runs, ${ov.wickets} wkts`],
    };
  }

  // Wickets / fall of wickets
  if (/\b(wicket|wickets|out|dismissed|fall of)\b/.test(q)) {
    if (snapshot.recentWickets.length === 0) {
      return { answer: 'No wickets have fallen yet in this match.', grounded: true, facts: [] };
    }
    const list = snapshot.recentWickets
      .map((w) => `${w.player} (${w.score}/${w.wicket} in ${w.overs})`)
      .join(', ');
    return {
      answer: `There have been ${snapshot.totals.wickets} wicket${snapshot.totals.wickets === 1 ? '' : 's'} so far. Most recent: ${list}.`,
      grounded: true,
      facts: snapshot.recentWickets.map((w) => `${w.wicket}-${w.score} ${w.player}`),
    };
  }

  // Partnership / batting right now
  if (/\b(partnership|crease|batting now|striker|non-striker|bowling now)\b/.test(q)) {
    return {
      answer: `At the crease: ${cs.striker} (striker) and ${cs.nonStriker} (non-striker), facing ${cs.bowler}. Current partnership is ${cs.currentPartnership.runs} runs off ${cs.currentPartnership.balls} balls.`,
      grounded: true,
      facts: [`Partnership: ${cs.currentPartnership.runs} (${cs.currentPartnership.balls})`],
    };
  }

  // Run rate / score / overs / status
  if (/\b(score|run rate|overs|rr|summary|status|match|playing)\b/.test(q)) {
    const chase =
      cs.target !== null
        ? ` Chasing ${cs.target} (need ${cs.runsNeeded} off ${cs.ballsRemaining} balls, RRR ${cs.requiredRunRate}).`
        : '';
    return {
      answer: `${cs.battingTeam} are ${cs.runs}/${cs.wickets} in ${cs.overs} overs (run rate ${cs.runRate}).${chase} ${cs.striker} and ${cs.nonStriker} are at the crease against ${cs.bowler}.`.trim(),
      grounded: true,
      facts: [`${cs.battingTeam} ${cs.runs}/${cs.wickets} (${cs.overs})`],
    };
  }

  // Default honest refusal when we cannot verify the question from ball data
  return {
    answer:
      "I couldn't find an exact answer to that in the stored match data. Try asking about the score, run rate, top scorer, leading wicket-taker, boundaries, extras, last over, partnership, or a specific player's stats.",
    grounded: false,
    refused: true,
    facts: [],
  };
}

export async function answerMatchQuestion(question, snapshot) {
  const q = String(question || '').trim();
  if (!q) {
    return { answer: 'Please enter a question about this match.', grounded: false, source: 'validator', facts: [] };
  }

  // Always refuse clearly unsupported topics BEFORE calling any LLM
  for (const pattern of UNSUPPORTED_PATTERNS) {
    if (pattern.test(q)) {
      return {
        ...deterministicAnswer(q, snapshot),
        source: 'guardrail',
      };
    }
  }

  if (getAiProviderName() !== 'grounded-local') {
    const systemPrompt = [
      'You are Krikbuzz Live stats assistant.',
      'Answer the user question using ONLY the JSON match snapshot below.',
      'NEVER invent, estimate, or round any number not present in the JSON.',
      'If the JSON does not contain enough information to answer, reply starting with "REFUSE:" followed by a brief explanation.',
      'Keep your answer concise (1-3 sentences).',
    ].join(' ');

    const llm = await callLlm(
      systemPrompt,
      `MATCH_STATS_JSON:\n${JSON.stringify(snapshot)}\n\nQUESTION: ${q}`,
      { timeoutMs: 4500, maxTokens: 140 },
    );

    if (llm?.text) {
      if (/^REFUSE\b/i.test(llm.text)) {
        return {
          answer: llm.text.replace(/^REFUSE\s*:?\s*/i, '').trim() || "I don't have that information in the match data.",
          grounded: false,
          refused: true,
          source: llm.source,
          facts: [],
        };
      }
      const check = verifyNumbersGrounded(llm.text, snapshot);
      if (check.ok) {
        return {
          answer: llm.text.trim(),
          grounded: true,
          source: llm.source,
          facts: [],
        };
      }
      // Numeric hallucination caught by verifier — fall back safely!
      console.warn(`[ai:guardrail] Rejected ungrounded number "${check.ungroundedNumber}" from ${llm.source}`);
    }
  }

  return {
    ...deterministicAnswer(q, snapshot),
    source: 'grounded-local',
  };
}

// ---------------------------------------------------------------------------
// G2: Innings Summary with 3 highlights
// ---------------------------------------------------------------------------
export async function generateInningsSummary(inningsStats, inningsNumber) {
  const batters = [...inningsStats.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const bowlers = [...inningsStats.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  const topBat = batters[0];
  const topBowl = bowlers[0];

  const highlights = [
    topBat
      ? `Top knock: ${topBat.name} scored ${topBat.runs} off ${topBat.balls} balls (${topBat.fours} fours, ${topBat.sixes} sixes, SR ${topBat.strikeRate}).`
      : `${inningsStats.battingTeam} posted ${inningsStats.runs}/${inningsStats.wickets} in ${inningsStats.overs} overs.`,
    topBowl
      ? `Pick of the bowlers: ${topBowl.name} returned ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs (econ ${topBowl.economy}).`
      : `${inningsStats.bowlingTeam} conceded ${inningsStats.extras.total} extras.`,
    `Team tempo: ${inningsStats.runs}/${inningsStats.wickets} in ${inningsStats.overs} overs (RR ${inningsStats.runRate}) with ${inningsStats.fours} fours and ${inningsStats.sixes} sixes.`,
  ];

  const summaryText = `${inningsStats.battingTeam} finished innings ${inningsNumber} at ${inningsStats.runs}/${inningsStats.wickets} (${inningsStats.overs} overs, run rate ${inningsStats.runRate}).`;

  if (getAiProviderName() !== 'grounded-local') {
    const llm = await callLlm(
      'Summarize this cricket innings in ONE crisp sentence followed by NO extra text, using ONLY numbers in the JSON.',
      JSON.stringify({
        innings: inningsNumber,
        battingTeam: inningsStats.battingTeam,
        runs: inningsStats.runs,
        wickets: inningsStats.wickets,
        overs: inningsStats.overs,
        runRate: inningsStats.runRate,
        fours: inningsStats.fours,
        sixes: inningsStats.sixes,
        topBatter: topBat || null,
        topBowler: topBowl || null,
      }),
      { timeoutMs: 3500, maxTokens: 90 },
    );
    if (llm?.text && verifyNumbersGrounded(llm.text, { inningsStats, topBat, topBowl }).ok) {
      return {
        summaryText: llm.text.trim(),
        highlights,
        source: llm.source,
      };
    }
  }

  return { summaryText, highlights, source: 'grounded-local' };
}
