export const BUCKETS = ['0-5', '6-10', '11+'];

export function formatOvers(legalBalls) {
  const safe = Math.max(0, Math.floor(legalBalls || 0));
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

export function calcRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return '0.00';
  return ((runs * 6) / legalBalls).toFixed(2);
}

export function calcStrikeRate(runs, balls) {
  if (!balls || balls <= 0) return '0.0';
  return ((runs * 100) / balls).toFixed(1);
}

export function bucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = bucketForRuns(actualRuns);
  const pIdx = BUCKETS.indexOf(predictedBucket);
  const aIdx = BUCKETS.indexOf(actualBucket);
  if (pIdx === -1 || aIdx === -1) {
    return { actualBucket, points: 0, outcome: 'invalid' };
  }
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return { actualBucket, points: 10, outcome: 'exact' };
  if (diff === 1) return { actualBucket, points: 3, outcome: 'adjacent' };
  return { actualBucket, points: 0, outcome: 'miss' };
}

export function isValidBucket(bucket) {
  return BUCKETS.includes(bucket);
}

/**
 * Deterministic, live-model Win Probability derived strictly from current scorecard state.
 * Clamped to [2, 98] while match is live; snaps to 100/0 or 50/50 when completed.
 */
export function computeWinProbability(scorecard, teamA, teamB) {
  const clamp = (n, min, max) => Math.max(min, Math.min(max, Math.round(n)));
  const battingTeam = scorecard.battingTeam;
  const bowlingTeam = scorecard.bowlingTeam;

  let battingPct = 50;
  if (scorecard.status === 'completed') {
    if (!scorecard.resultText || /tied/i.test(scorecard.resultText)) {
      battingPct = 50;
    } else if (scorecard.resultText.startsWith(battingTeam)) {
      battingPct = 100;
    } else {
      battingPct = 0;
    }
  } else if (scorecard.currentInnings === 1) {
    const crr = Number(scorecard.runRate) || 8;
    const wicketsInHand = 10 - scorecard.wickets;
    const oversDone = scorecard.legalBalls / 6;
    const weight = Math.min(1, oversDone / 8);
    // T20 par benchmark: ~8.5 rpo with steady wicket preservation
    const rateEdge = (crr - 8.2) * 3.8;
    const expectedWktsLost = (oversDone / Math.max(1, scorecard.maxOvers)) * 6;
    const wicketEdge = (expectedWktsLost - scorecard.wickets) * 4.5;
    const raw = 50 + (rateEdge + wicketEdge) * (0.35 + 0.65 * weight) + (wicketsInHand - 10) * 0.2;
    battingPct = clamp(raw, 8, 92);
  } else {
    // Second innings chase model: RRR vs par resources
    const needed = scorecard.runsNeeded ?? 0;
    const ballsLeft = scorecard.ballsRemaining ?? 0;
    const wicketsInHand = 10 - scorecard.wickets;
    if (needed <= 0) {
      battingPct = 100;
    } else if (ballsLeft <= 0 || wicketsInHand <= 0) {
      battingPct = 0;
    } else {
      const rrr = (needed * 6) / ballsLeft;
      const wicketFactor = wicketsInHand / 10;
      // Comfortable chase around 7.5 rrr with plenty of wickets
      const pressure = rrr - 7.8 - (wicketFactor - 0.5) * 4.2;
      // Logistic curve
      const prob = 1 / (1 + Math.exp(pressure * 0.58));
      battingPct = clamp(prob * 100, 2, 98);
    }
  }

  const bowlingPct = 100 - battingPct;
  const teamAPct = battingTeam === teamA ? battingPct : bowlingPct;
  const teamBPct = 100 - teamAPct;

  return {
    battingTeam,
    bowlingTeam,
    battingPct,
    bowlingPct,
    [teamA]: teamAPct,
    [teamB]: teamBPct,
    teamA,
    teamB,
    teamAPct,
    teamBPct,
  };
}

export const DEMO_ROSTER = {
  'India': {
    short: 'IND',
    color: '#2563eb',
    batters: [
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Arshdeep Singh',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Hardik Pandya',
      'Kuldeep Yadav',
      'Axar Patel',
      'Ravindra Jadeja',
    ],
  },
  'Australia': {
    short: 'AUS',
    color: '#eab308',
    batters: [
      'Travis Head',
      'David Warner',
      'Mitchell Marsh',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Tim David',
      'Matthew Wade',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
    bowlers: [
      'Mitchell Starc',
      'Josh Hazlewood',
      'Pat Cummins',
      'Adam Zampa',
      'Glenn Maxwell',
      'Marcus Stoinis',
    ],
  },
};

export const SECOND_ROSTER = {
  'Mumbai Indians': {
    short: 'MI',
    color: '#0284c7',
    batters: [
      'Ishan Kishan',
      'Rohit Sharma',
      'Suryakumar Yadav',
      'Tilak Varma',
      'Hardik Pandya',
      'Tim David',
      'Mohammad Nabi',
      'Piyush Chawla',
      'Gerald Coetzee',
      'Jasprit Bumrah',
      'Nuwan Thushara',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Gerald Coetzee',
      'Hardik Pandya',
      'Piyush Chawla',
      'Mohammad Nabi',
    ],
  },
  'Chennai Super Kings': {
    short: 'CSK',
    color: '#facc15',
    batters: [
      'Ruturaj Gaikwad',
      'Rachin Ravindra',
      'Ajinkya Rahane',
      'Shivam Dube',
      'Daryl Mitchell',
      'MS Dhoni',
      'Ravindra Jadeja',
      'Shardul Thakur',
      'Deepak Chahar',
      'Maheesh Theekshana',
      'Matheesha Pathirana',
    ],
    bowlers: [
      'Deepak Chahar',
      'Matheesha Pathirana',
      'Shardul Thakur',
      'Ravindra Jadeja',
      'Maheesh Theekshana',
    ],
  },
};

export function createInningsStats(battingTeam, bowlingTeam, maxOvers) {
  return {
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: '0.00',
    maxOvers,
    extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 },
    fours: 0,
    sixes: 0,
    dots: 0,
    batters: {},
    bowlers: {},
    fallOfWickets: [],
    overSummaries: [],
    lastOverRuns: 0,
    powerplayRuns: 0,
    powerplayWickets: 0,
    currentPartnership: { runs: 0, balls: 0 },
    maxBallOver: 0,
    completed: false,
  };
}

function getOrInitBatter(map, name, order) {
  if (!map[name]) {
    map[name] = {
      name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      strikeRate: '0.0',
      out: false,
      dismissal: 'not out',
      order,
    };
  }
  return map[name];
}

function getOrInitBowler(map, name, order) {
  if (!map[name]) {
    map[name] = {
      name,
      legalBalls: 0,
      overs: '0.0',
      runs: 0,
      wickets: 0,
      economy: '0.00',
      wides: 0,
      noBalls: 0,
      dots: 0,
      order,
    };
  }
  return map[name];
}

export function buildInningsStats(balls, battingTeam, bowlingTeam, maxOvers) {
  const stats = createInningsStats(battingTeam, bowlingTeam, maxOvers);
  let batterOrder = 0;
  let bowlerOrder = 0;
  const overMap = new Map();
  let partnershipRuns = 0;
  let partnershipBalls = 0;

  for (const ball of balls) {
    stats.runs += ball.totalRuns;
    stats.extras.total += ball.extraRuns;
    if (ball.extraType === 'WD') stats.extras.wides += ball.extraRuns;
    if (ball.extraType === 'NB') stats.extras.noBalls += ball.extraRuns;
    if (ball.extraType === 'B') stats.extras.byes += ball.extraRuns;
    if (ball.extraType === 'LB') stats.extras.legByes += ball.extraRuns;

    if (ball.isLegal) {
      stats.legalBalls += 1;
      partnershipBalls += 1;
    }

    if (ball.over > stats.maxBallOver) {
      stats.maxBallOver = ball.over;
    }

    if (ball.over <= 6) {
      stats.powerplayRuns += ball.totalRuns;
      if (ball.isWicket) stats.powerplayWickets += 1;
    }

    partnershipRuns += ball.totalRuns;

    // Batter stats
    const striker = getOrInitBatter(stats.batters, ball.striker, batterOrder);
    if (striker.order === batterOrder) batterOrder += 1;
    const nonStriker = getOrInitBatter(stats.batters, ball.nonStriker, batterOrder);
    if (nonStriker.order === batterOrder) batterOrder += 1;

    // Batter faces ball except on a wide
    if (ball.extraType !== 'WD') {
      striker.balls += 1;
      striker.runs += ball.batterRuns;
      if (ball.batterRuns === 4 && !ball.extraType) {
        striker.fours += 1;
        stats.fours += 1;
      } else if (ball.batterRuns === 6 && !ball.extraType) {
        striker.sixes += 1;
        stats.sixes += 1;
      } else if (ball.totalRuns === 0 && ball.isLegal) {
        stats.dots += 1;
      }
    }

    // Bowler stats
    const bowler = getOrInitBowler(stats.bowlers, ball.bowler, bowlerOrder);
    if (bowler.order === bowlerOrder) bowlerOrder += 1;
    if (ball.isLegal) bowler.legalBalls += 1;
    // Byes & leg-byes not charged to bowler
    if (ball.extraType !== 'B' && ball.extraType !== 'LB') {
      bowler.runs += ball.totalRuns;
    }
    if (ball.extraType === 'WD') bowler.wides += 1;
    if (ball.extraType === 'NB') bowler.noBalls += 1;
    if (ball.totalRuns === 0 && ball.isLegal) bowler.dots += 1;

    if (ball.isWicket) {
      stats.wickets += 1;
      const outName = ball.dismissedPlayer || ball.striker;
      const outBatter = getOrInitBatter(stats.batters, outName, batterOrder);
      outBatter.out = true;
      outBatter.dismissal =
        ball.wicketKind === 'run out'
          ? 'run out'
          : ball.wicketKind === 'lbw'
            ? `lbw b ${ball.bowler}`
            : ball.wicketKind === 'stumped'
              ? `st wk b ${ball.bowler}`
              : ball.wicketKind === 'caught'
                ? `c field b ${ball.bowler}`
                : `b ${ball.bowler}`;
      if (ball.wicketKind !== 'run out') {
        bowler.wickets += 1;
      }
      stats.fallOfWickets.push({
        wicket: stats.wickets,
        score: stats.runs,
        overs: formatOvers(stats.legalBalls),
        player: outName,
        bowler: ball.bowler,
        kind: ball.wicketKind || 'bowled',
        seq: ball.seq,
      });
      partnershipRuns = 0;
      partnershipBalls = 0;
    }

    // Over summary accumulation
    if (!overMap.has(ball.over)) {
      overMap.set(ball.over, {
        over: ball.over,
        bowler: ball.bowler,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        balls: [],
        completed: false,
      });
    }
    const ov = overMap.get(ball.over);
    ov.runs += ball.totalRuns;
    if (ball.isWicket) ov.wickets += 1;
    if (ball.isLegal) ov.legalBalls += 1;
    ov.balls.push(ball.label);
    if (ov.legalBalls >= 6) ov.completed = true;
  }

  for (const b of Object.values(stats.batters)) {
    b.strikeRate = calcStrikeRate(b.runs, b.balls);
  }
  for (const bw of Object.values(stats.bowlers)) {
    bw.overs = formatOvers(bw.legalBalls);
    bw.economy = calcRunRate(bw.runs, bw.legalBalls);
  }

  stats.overs = formatOvers(stats.legalBalls);
  stats.runRate = calcRunRate(stats.runs, stats.legalBalls);
  stats.currentPartnership = { runs: partnershipRuns, balls: partnershipBalls };
  stats.overSummaries = Array.from(overMap.values()).sort((a, b) => a.over - b.over);
  if (stats.overSummaries.length > 0) {
    stats.lastOverRuns = stats.overSummaries[stats.overSummaries.length - 1].runs;
  }
  stats.completed = stats.wickets >= 10 || stats.legalBalls >= maxOvers * 6;

  return stats;
}

export function computeNextBattingState(matchRow, cycleBalls) {
  const roster = JSON.parse(matchRow.roster_json);
  const battingFirst = matchRow.batting_first;
  const bowlingFirst = battingFirst === matchRow.team_a ? matchRow.team_b : matchRow.team_a;

  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const inn1 = buildInningsStats(inn1Balls, battingFirst, bowlingFirst, matchRow.max_overs);
  const target = inn1.completed ? inn1.runs + 1 : null;

  const inn2 = buildInningsStats(inn2Balls, bowlingFirst, battingFirst, matchRow.max_overs);
  if (target !== null && inn2.runs >= target) {
    inn2.completed = true;
  }

  const currentInnings = inn1.completed && (inn2Balls.length > 0 || inn1.completed) ? 2 : 1;
  const activeStats = currentInnings === 1 ? inn1 : inn2;
  const activeBalls = currentInnings === 1 ? inn1Balls : inn2Balls;
  const lastBall = activeBalls[activeBalls.length - 1] || null;
  const lastAnyBall = cycleBalls[cycleBalls.length - 1] || null;

  let matchCompleted = false;
  let resultText = null;
  if (inn1.completed && inn2.completed) {
    matchCompleted = true;
    if (inn2.runs >= target) {
      const wktsLeft = 10 - inn2.wickets;
      resultText = `${bowlingFirst} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
    } else if (inn2.runs === inn1.runs) {
      resultText = 'Match tied';
    } else {
      const margin = inn1.runs - inn2.runs;
      resultText = `${battingFirst} won by ${margin} run${margin === 1 ? '' : 's'}`;
    }
  }

  const ballsRemaining = Math.max(0, matchRow.max_overs * 6 - inn2.legalBalls);
  const runsNeeded = target !== null ? Math.max(0, target - inn2.runs) : null;
  const requiredRunRate =
    target !== null && currentInnings === 2 && !matchCompleted
      ? ballsRemaining > 0
        ? ((runsNeeded * 6) / ballsRemaining).toFixed(2)
        : runsNeeded > 0
          ? '∞'
          : '0.00'
      : null;

  // Determine striker, non-striker, bowler
  const battingRoster = roster[activeStats.battingTeam].batters;
  const bowlingRoster = roster[activeStats.bowlingTeam].bowlers;

  let striker = battingRoster[0];
  let nonStriker = battingRoster[1];
  let bowler = bowlingRoster[0];

  if (lastBall) {
    const outSet = new Set(activeStats.fallOfWickets.map((f) => f.player));
    const nextBatter = battingRoster.find(
      (name) => !outSet.has(name) && name !== lastBall.striker && name !== lastBall.nonStriker,
    );

    if (lastBall.isWicket) {
      const dismissed = lastBall.dismissedPlayer || lastBall.striker;
      const survivor = dismissed === lastBall.striker ? lastBall.nonStriker : lastBall.striker;
      striker = nextBatter || survivor;
      nonStriker = survivor;
    } else {
      striker = lastBall.striker;
      nonStriker = lastBall.nonStriker;
      // Rotate strike on odd batter runs (or odd bye/leg-bye runs)
      const rotateRuns =
        lastBall.extraType === 'B' || lastBall.extraType === 'LB'
          ? lastBall.extraRuns
          : lastBall.batterRuns;
      if (rotateRuns % 2 === 1) {
        [striker, nonStriker] = [nonStriker, striker];
      }
    }

    // End of over rotation and bowler change
    const overJustEnded = lastBall.isLegal && activeStats.legalBalls % 6 === 0;
    if (overJustEnded) {
      [striker, nonStriker] = [nonStriker, striker];
      const nextOverIdx = Math.floor(activeStats.legalBalls / 6);
      const prevBowler = lastBall.bowler;
      let candidate = bowlingRoster[nextOverIdx % bowlingRoster.length];
      if (candidate === prevBowler) {
        candidate = bowlingRoster[(nextOverIdx + 1) % bowlingRoster.length];
      }
      bowler = candidate;
    } else {
      bowler = lastBall.bowler;
    }
  }

  // Over prediction window (1-based)
  // An over is locked once ANY delivery of that over has occurred.
  const startedOver = activeStats.maxBallOver; // 0 if no balls yet, 1 during over 1, etc.
  const nextPredictableOver =
    startedOver === 0
      ? 1
      : activeStats.legalBalls % 6 === 0 && activeStats.legalBalls === startedOver * 6
        ? startedOver + 1
        : startedOver + 1;

  // Notice: at legalBalls = 0..5 in over 1, maxBallOver = 1, so over 1 is locked and over 2 is open.
  // At legalBalls = 6 (end of over 1), maxBallOver = 1, so over 2 hasn't started yet and IS open!
  const openPredictionOver = matchCompleted
    ? null
    : nextPredictableOver <= matchRow.max_overs
      ? nextPredictableOver
      : null;

  const scorecard = {
    matchId: matchRow.id,
    cycle: matchRow.current_cycle,
    status: matchCompleted ? 'completed' : 'live',
    resultText,
    currentInnings,
    battingTeam: activeStats.battingTeam,
    bowlingTeam: activeStats.bowlingTeam,
    runs: activeStats.runs,
    wickets: activeStats.wickets,
    legalBalls: activeStats.legalBalls,
    overs: activeStats.overs,
    maxOvers: matchRow.max_overs,
    runRate: activeStats.runRate,
    target,
    runsNeeded,
    ballsRemaining: currentInnings === 2 ? ballsRemaining : Math.max(0, matchRow.max_overs * 6 - inn1.legalBalls),
    requiredRunRate,
    striker,
    nonStriker,
    bowler,
    extras: activeStats.extras,
    fours: activeStats.fours,
    sixes: activeStats.sixes,
    powerplayRuns: activeStats.powerplayRuns,
    powerplayWickets: activeStats.powerplayWickets,
    currentPartnership: activeStats.currentPartnership,
    lastBallLabel: lastAnyBall?.label || null,
    lastSeq: lastAnyBall?.seq || 0,
    recentBalls: activeBalls.slice(-12).map((b) => ({
      seq: b.seq,
      overBall: b.overBall,
      label: b.label,
      isWicket: b.isWicket,
      runs: b.totalRuns,
      isLegal: b.isLegal,
    })),
    openPredictionOver,
    startedOver,
    innings: {
      1: {
        battingTeam: inn1.battingTeam,
        bowlingTeam: inn1.bowlingTeam,
        runs: inn1.runs,
        wickets: inn1.wickets,
        legalBalls: inn1.legalBalls,
        overs: inn1.overs,
        runRate: inn1.runRate,
        completed: inn1.completed,
        extras: inn1.extras,
        fours: inn1.fours,
        sixes: inn1.sixes,
        dots: inn1.dots,
        powerplayRuns: inn1.powerplayRuns,
        powerplayWickets: inn1.powerplayWickets,
        batters: Object.values(inn1.batters).sort((a, b) => a.order - b.order),
        bowlers: Object.values(inn1.bowlers).sort((a, b) => a.order - b.order),
        fallOfWickets: inn1.fallOfWickets,
        overSummaries: inn1.overSummaries,
      },
      2: {
        battingTeam: inn2.battingTeam,
        bowlingTeam: inn2.bowlingTeam,
        runs: inn2.runs,
        wickets: inn2.wickets,
        legalBalls: inn2.legalBalls,
        overs: inn2.overs,
        runRate: inn2.runRate,
        completed: inn2.completed,
        extras: inn2.extras,
        fours: inn2.fours,
        sixes: inn2.sixes,
        dots: inn2.dots,
        powerplayRuns: inn2.powerplayRuns,
        powerplayWickets: inn2.powerplayWickets,
        batters: Object.values(inn2.batters).sort((a, b) => a.order - b.order),
        bowlers: Object.values(inn2.bowlers).sort((a, b) => a.order - b.order),
        fallOfWickets: inn2.fallOfWickets,
        overSummaries: inn2.overSummaries,
      },
    },
  };

  scorecard.winProbability = computeWinProbability(scorecard, matchRow.team_a, matchRow.team_b);

  return {
    scorecard,
    inn1,
    inn2,
    currentInnings,
    matchCompleted,
    resultText,
    striker,
    nonStriker,
    bowler,
    target,
    openPredictionOver,
    startedOver,
    battingRoster,
    bowlingRoster,
  };
}

/**
 * Returns whether predicting (innings, overNum) is locked.
 * Over numbers are 1-based (Over 1 = balls 0.1..0.6).
 */
export function isOverPredictionLocked(matchState, innings, overNum) {
  if (matchState.matchCompleted) return { locked: true, reason: 'Match is already completed' };
  if (innings < matchState.currentInnings) {
    return { locked: true, reason: `Innings ${innings} is already complete` };
  }
  if (innings === matchState.currentInnings) {
    const activeInn = matchState.scorecard.innings[innings];
    const maxBallOver =
      activeInn.overSummaries.length > 0
        ? activeInn.overSummaries[activeInn.overSummaries.length - 1].over
        : 0;
    if (overNum <= maxBallOver) {
      return { locked: true, reason: `Over ${overNum} has already started` };
    }
  }
  return { locked: false };
}

/**
 * Computes authoritative stats snapshot for grounded AI Q&A.
 */
export function buildStatsSnapshot(matchRow, matchState, cycleBalls) {
  const allBatters = [];
  const allBowlers = [];
  for (const innNum of [1, 2]) {
    const inn = matchState.scorecard.innings[innNum];
    for (const b of inn.batters) {
      allBatters.push({ ...b, innings: innNum, team: inn.battingTeam });
    }
    for (const bw of inn.bowlers) {
      allBowlers.push({ ...bw, innings: innNum, team: inn.bowlingTeam });
    }
  }

  const topScorer = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] || null;
  const topSixHitter = [...allBatters].sort((a, b) => b.sixes - a.sixes || b.runs - a.runs)[0] || null;
  const topFourHitter = [...allBatters].sort((a, b) => b.fours - a.fours || b.runs - a.runs)[0] || null;
  const topBowler =
    [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] || null;
  const bestEconomyBowler =
    [...allBowlers]
      .filter((bw) => bw.legalBalls >= 6)
      .sort((a, b) => Number(a.economy) - Number(b.economy))[0] || null;

  const sc = matchState.scorecard;
  const activeInn = sc.innings[sc.currentInnings];
  const lastBall = cycleBalls[cycleBalls.length - 1] || null;
  const recentWickets = [...sc.innings[1].fallOfWickets, ...sc.innings[2].fallOfWickets].slice(-5);

  const totalFours = sc.innings[1].fours + sc.innings[2].fours;
  const totalSixes = sc.innings[1].sixes + sc.innings[2].sixes;
  const totalWickets = sc.innings[1].wickets + sc.innings[2].wickets;
  const totalExtras = sc.innings[1].extras.total + sc.innings[2].extras.total;

  return {
    match: {
      id: matchRow.id,
      title: matchRow.title,
      venue: matchRow.venue,
      format: matchRow.format,
      maxOvers: matchRow.max_overs,
      teamA: matchRow.team_a,
      teamB: matchRow.team_b,
      toss: matchRow.toss,
      status: sc.status,
      resultText: sc.resultText,
    },
    currentScore: {
      innings: sc.currentInnings,
      battingTeam: sc.battingTeam,
      bowlingTeam: sc.bowlingTeam,
      runs: sc.runs,
      wickets: sc.wickets,
      overs: sc.overs,
      legalBalls: sc.legalBalls,
      runRate: sc.runRate,
      target: sc.target,
      runsNeeded: sc.runsNeeded,
      ballsRemaining: sc.ballsRemaining,
      requiredRunRate: sc.requiredRunRate,
      striker: sc.striker,
      nonStriker: sc.nonStriker,
      bowler: sc.bowler,
      partnership: sc.currentPartnership,
    },
    totals: {
      fours: totalFours,
      sixes: totalSixes,
      wickets: totalWickets,
      extras: totalExtras,
      ballsBowled: cycleBalls.length,
    },
    leaders: {
      topScorer,
      topBowler,
      topSixHitter,
      topFourHitter,
      bestEconomyBowler,
    },
    innings1: {
      battingTeam: sc.innings[1].battingTeam,
      runs: sc.innings[1].runs,
      wickets: sc.innings[1].wickets,
      overs: sc.innings[1].overs,
      runRate: sc.innings[1].runRate,
      powerplayRuns: sc.innings[1].powerplayRuns,
      powerplayWickets: sc.innings[1].powerplayWickets,
      extras: sc.innings[1].extras,
      fours: sc.innings[1].fours,
      sixes: sc.innings[1].sixes,
    },
    innings2: {
      battingTeam: sc.innings[2].battingTeam,
      runs: sc.innings[2].runs,
      wickets: sc.innings[2].wickets,
      overs: sc.innings[2].overs,
      runRate: sc.innings[2].runRate,
      powerplayRuns: sc.innings[2].powerplayRuns,
      powerplayWickets: sc.innings[2].powerplayWickets,
      extras: sc.innings[2].extras,
      fours: sc.innings[2].fours,
      sixes: sc.innings[2].sixes,
    },
    recentOvers: activeInn.overSummaries.slice(-5).map((o) => ({
      over: o.over,
      bowler: o.bowler,
      runs: o.runs,
      wickets: o.wickets,
      balls: o.balls,
    })),
    recentWickets,
    lastBall: lastBall
      ? {
          seq: lastBall.seq,
          overBall: lastBall.overBall,
          striker: lastBall.striker,
          bowler: lastBall.bowler,
          label: lastBall.label,
          runs: lastBall.totalRuns,
          isWicket: lastBall.isWicket,
          wicketKind: lastBall.wicketKind,
        }
      : null,
    batters: allBatters,
    bowlers: allBowlers,
  };
}
