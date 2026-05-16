require("dotenv").config();
const https = require("https");

const COINGECKO_API = "api.coingecko.com";
const CRYPTO_PANIC_API = "cryptopanic.com";

// Simple cache for API responses (60s TTL)
const cache = new Map();
const CACHE_TTL = 60000;

function getCached(key) {
  const entry = cache.get(key);
  if (entry && Date.now() - entry.ts < CACHE_TTL) {
    return entry.data;
  }
  return null;
}

function setCache(key, data) {
  cache.set(key, { data, ts: Date.now() });
}

// ============ UTILS ============

function httpGet(hostname, path) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname,
      port: 443,
      path,
      method: "GET",
      headers: {
        "Accept": "application/json",
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Origin": "https://asdef.bot",
        "Referer": "https://www.coingecko.com/",
      }
    };
    const req = https.request(options, (res) => {
      if (res.statusCode === 429 || res.statusCode === 403) {
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => resolve(data));
    });
    req.on("error", reject);
    req.setTimeout(15000, () => { req.destroy(); reject(new Error("Timeout")); });
    req.end();
  });
}

function parseJSON(str) {
  try { return JSON.parse(str); } catch { return null; }
}

// ============ CONFIG ============

const ASSETS = {
  btc: { id: "bitcoin", symbol: "BTC", name: "Bitcoin" },
  eth: { id: "ethereum", symbol: "ETH", name: "Ethereum" },
};

const TIMEFRAMES = {
  "1h": 1, "1d": 7, "1w": 30, "1m": 90,
};

// ============ NEWS AGENT ============

async function getNews(coin = "BTC") {
  try {
    // Use CoinGecko simple news/trending
    const coinId = ASSETS[coin.toLowerCase()]?.id || "bitcoin";
    const data = await httpGet(COINGECKO_API, `/api/v3/coins/${coinId}/status_updates?per_page=5`);
    const updates = parseJSON(data);
    
    if (!updates || !updates.status_updates) {
      return { bias: "neutral", news: [], reasoning: "No news available" };
    }
    
    const items = updates.status_updates.slice(0, 5).map(u => ({
      title: u.title?.slice(0, 100),
      published_at: u.published_at,
      doomslug: u.doomslug,
    }));
    
    // Simple bias based on keywords
    let bullish = 0, bearish = 0;
    const keywords = {
      bullish: ["surge", "rally", "bull", "gain", "high", "adoption", "etf", "approve", "breakout", "all-time high"],
      bearish: ["crash", "drop", "bear", "hack", "ban", "reject", "sell", "crackdown", "regulation", "warn"],
    };
    
    items.forEach(item => {
      const title = item.title?.toLowerCase() || "";
      keywords.bullish.forEach(k => { if (title.includes(k)) bullish++; });
      keywords.bearish.forEach(k => { if (title.includes(k)) bearish++; });
    });
    
    const bias = bullish > bearish ? "bullish" : bearish > bullish ? "bearish" : "neutral";
    const reasoning = `News: ${bullish} bullish, ${bearish} bearish keywords`;
    
    return { bias, news: items, reasoning };
  } catch (error) {
    console.error("News agent error:", error.message);
    return { bias: "neutral", news: [], reasoning: "News fetch failed" };
  }
}

// ============ SENTIMENT AGENT ============

async function getSentiment(coin = "BTC") {
  const coinId = ASSETS[coin.toLowerCase()]?.id || "bitcoin";
  const cacheKey = `sent_${coinId}`;
  
  const cached = getCached(cacheKey);
  if (cached) return cached;
  
  try {
    const data = await httpGet(COINGECKO_API, `/api/v3/simple/price?ids=${coinId}&vs_currencies=usd&include_24hr_change=true`);
    const priceData = parseJSON(data);
    
    if (!priceData || !priceData[coinId]) {
      const result = { sentiment: "neutral", score: 50, reasoning: "No data", change24h: 0 };
      setCache(cacheKey, result);
      return result;
    }
    
    const price = priceData[coinId].usd;
    const change24h = priceData[coinId].usd_24h_change;
    
    let sentiment = "neutral";
    let score = 50;
    
    if (change24h > 5) { sentiment = "risk-on"; score = Math.min(80, 50 + change24h * 2); }
    else if (change24h > 2) { sentiment = "risk-on"; score = 55 + change24h * 2; }
    else if (change24h < -5) { sentiment = "risk-off"; score = Math.max(20, 50 + change24h * 2); }
    else if (change24h < -2) { sentiment = "risk-off"; score = 45 + change24h * 2; }
    
    const result = {
      sentiment, score, change24h,
      reasoning: `24h change: ${change24h?.toFixed(2)}%, score: ${score.toFixed(0)}`,
    };
    setCache(cacheKey, result);
    return result;
  } catch (error) {
    console.error("Sentiment error:", error.message);
    const result = { sentiment: "neutral", score: 50, reasoning: "Sentiment fetch failed", change24h: 0 };
    setCache(cacheKey, result);
    return result;
  }
}

// ============ FEAR & GREED INDEX ============

async function getFearGreed() {
  const cacheKey = "fear_greed";
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const data = await httpGet("api.alternative.me", "/fng/?limit=1");
    const parsed = parseJSON(data);

    if (!parsed || !parsed.data || !parsed.data[0]) {
      const result = { value: 50, classification: "neutral", reasoning: "No data" };
      setCache(cacheKey, result);
      return result;
    }

    const item = parsed.data[0];
    const value = parseInt(item.value, 10);
    let classification = "neutral";
    let sentiment = "neutral";

    if (value <= 25) { classification = "Extreme Fear"; sentiment = "risk-off"; }
    else if (value <= 45) { classification = "Fear"; sentiment = "risk-off"; }
    else if (value <= 55) { classification = "Neutral"; sentiment = "neutral"; }
    else if (value <= 75) { classification = "Greed"; sentiment = "risk-on"; }
    else { classification = "Extreme Greed"; sentiment = "risk-on"; }

    const result = {
      value,
      classification,
      sentiment,
      timestamp: item.timestamp,
      reasoning: `F&G: ${value} (${classification})`,
    };
    setCache(cacheKey, result);
    return result;
  } catch (error) {
    console.error("Fear & Greed error:", error.message);
    const result = { value: 50, classification: "neutral", sentiment: "neutral", reasoning: "Fetch failed" };
    setCache(cacheKey, result);
    return result;
  }
}

// ============ GLOBAL MARKET DATA ============

async function getGlobalData() {
  const cacheKey = "global_data";
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const data = await httpGet(COINGECKO_API, "/api/v3/global");
    const parsed = parseJSON(data);

    if (!parsed || !parsed.data) {
      const result = { btcDominance: 50, totalMarketCap: 0, reasoning: "No data" };
      setCache(cacheKey, result);
      return result;
    }

    const btcDominance = parsed.data.market_cap_percentage?.btc || 50;
    const totalMarketCap = parsed.data.total_market_cap?.usd || 0;
    const totalVolume = parsed.data.total_volume?.usd || 0;

    // High BTC dominance = risk-off (altcoins suffering)
    // Low BTC dominance = risk-on (altseason)
    let btcSentiment = "neutral";
    if (btcDominance > 55) btcSentiment = "risk-off";
    else if (btcDominance < 45) btcSentiment = "risk-on";

    const result = {
      btcDominance,
      totalMarketCap,
      totalVolume,
      btcSentiment,
      reasoning: `BTC dominance: ${btcDominance.toFixed(1)}%`,
    };
    setCache(cacheKey, result);
    return result;
  } catch (error) {
    console.error("Global data error:", error.message);
    const result = { btcDominance: 50, totalMarketCap: 0, btcSentiment: "neutral", reasoning: "Fetch failed" };
    setCache(cacheKey, result);
    return result;
  }
}

// ============ BINANCE FUNDING RATES ============

const BINANCE_SYMBOLS = {
  btc: "BTCUSDT",
  eth: "ETHUSDT",
};

async function getFundingRate(coin = "BTC") {
  const symbol = BINANCE_SYMBOLS[coin.toLowerCase()] || "BTCUSDT";
  const cacheKey = `funding_${symbol}`;

  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const data = await httpGet("fapi.binance.com", `/fapi/v1/fundingRate?symbol=${symbol}&limit=1`);
    const parsed = parseJSON(data);

    if (!parsed || !parsed[0]) {
      const result = { rate: 0, nextFunding: null, reasoning: "No data" };
      setCache(cacheKey, result);
      return result;
    }

    const funding = parsed[0];
    const rate = parseFloat(funding.fundingRate) * 100; // Convert to percentage
    const nextFunding = new Date(funding.nextFundingTime).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" });

    // Positive funding = long paying short (bearish)
    // Negative funding = short paying long (bullish)
    let sentiment = "neutral";
    if (rate > 0.01) sentiment = "risk-off"; // Longs paying - potential top
    else if (rate < -0.01) sentiment = "risk-on"; // Shorts paying - potential bottom

    const result = {
      rate: rate.toFixed(4),
      nextFunding,
      sentiment,
      reasoning: `Funding: ${rate.toFixed(4)}% (${rate > 0 ? "longs pay" : "shorts pay"})`,
    };
    setCache(cacheKey, result);
    return result;
  } catch (error) {
    console.error("Funding rate error:", error.message);
    const result = { rate: 0, nextFunding: null, sentiment: "neutral", reasoning: "Fetch failed" };
    setCache(cacheKey, result);
    return result;
  }
}

// ============ TECHNICAL AGENT ============

async function getTechnical(coin = "BTC") {
  const coinId = ASSETS[coin.toLowerCase()]?.id || "bitcoin";
  const cacheKey = `tech_${coinId}`;
  
  // Check cache
  const cached = getCached(cacheKey);
  if (cached) return cached;
  
  try {
    // Get ohlc for analysis - try multiple day ranges
    let ohlc = null;
    let lastErr = null;
    
    for (const days of [30, 14, 7]) {
      try {
        const data = await httpGet(COINGECKO_API, `/api/v3/coins/${coinId}/ohlc?vs_currency=usd&days=${days}`);
        const parsed = parseJSON(data);
        if (parsed && Array.isArray(parsed) && parsed.length >= 20) {
          ohlc = parsed;
          break;
        }
      } catch (e) { lastErr = e.message; }
    }
    
    // Validate OHLC data
    if (!ohlc || !Array.isArray(ohlc) || ohlc.length < 20) {
      console.error("OHLC insufficient:", ohlc?.length || 0, lastErr);
      // Fallback: simple price
      try {
        const pData = await httpGet(COINGECKO_API, `/api/v3/simple/price?ids=${coinId}&vs_currencies=usd`);
        const parsed = parseJSON(pData);
        if (parsed?.[coinId]?.usd) {
          const current = parsed[coinId].usd;
          const result = {
            trend: "unknown", bias: "neutral",
            levels: { support: current * 0.97, resistance: current * 1.03 },
            reasoning: `Fallback: ${current.toFixed(0)}`, rsi: 50,
            ema9: null, ema21: null, current,
          };
          setCache(cacheKey, result);
          return result;
        }
      } catch (e) {}
      
      const result = {
        trend: "unknown", bias: "neutral",
        levels: { support: null, resistance: null },
        reasoning: "Data unavailable", rsi: null,
        ema9: null, ema21: null, current: null,
      };
      setCache(cacheKey, result);
      return result;
    }
    
    const closes = ohlc.map(c => c[4]);
    const current = closes[closes.length - 1];
    
    if (!current || !isFinite(current)) {
      const result = {
        trend: "unknown", bias: "neutral",
        levels: { support: null, resistance: null },
        reasoning: "Invalid price data", rsi: null,
        ema9: null, ema21: null, current: null,
      };
      setCache(cacheKey, result);
      return result;
    }
    
    const ema9 = calculateEMA(closes, 9);
    const ema21 = calculateEMA(closes, 21);
    const rsi = calculateRSI(closes, 14);
    
    const highs = [], lows = [];
    for (let i = 10; i < closes.length; i++) {
      if (closes[i] > closes[i-1] && closes[i] > closes[i-2]) highs.push(closes[i]);
      if (closes[i] < closes[i-1] && closes[i] < closes[i-2]) lows.push(closes[i]);
    }
    
    const resistance = highs.length ? Math.max(...highs.slice(-5)) : current * 1.02;
    const support = lows.length ? Math.min(...lows.slice(-5)) : current * 0.98;
    
    let trend = "neutral", bias = "neutral";
    if (ema9 > ema21 * 1.01) { trend = "bullish"; bias = "bullish"; }
    else if (ema9 < ema21 * 0.99) { trend = "bearish"; bias = "bearish"; }
    if (rsi > 70) bias = "bearish";
    else if (rsi < 30) bias = "bullish";
    
    const result = {
      trend, bias, rsi: rsi || 50, ema9, ema21, current,
      levels: { resistance, support },
      reasoning: `EMA9: ${ema9?.toFixed(0)}, EMA21: ${ema21?.toFixed(0)}, RSI: ${rsi?.toFixed(1)}`,
    };
    setCache(cacheKey, result);
    return result;
  } catch (error) {
    console.error("Technical error:", error.message);
    const result = {
      trend: "unknown", bias: "neutral",
      levels: { support: null, resistance: null },
      reasoning: "Technical fetch failed", rsi: null,
      ema9: null, ema21: null, current: null,
    };
    setCache(cacheKey, result);
    return result;
  }
}

function calculateEMA(data, period) {
  if (data.length < period) return data[0];
  const k = 2 / (period + 1);
  let ema = data.slice(0, period).reduce((a, b) => a + b) / period;
  for (let i = period; i < data.length; i++) {
    ema = data[i] * k + ema * (1 - k);
  }
  return ema;
}

function calculateRSI(data, period = 14) {
  if (data.length < period + 1) return 50;
  
  let gains = 0, losses = 0;
  for (let i = data.length - period; i < data.length; i++) {
    const change = data[i] - data[i - 1];
    if (change > 0) gains += change;
    else losses -= change;
  }
  
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - (100 / (1 + rs));
}

// ============ RISK AGENT ============

function analyzeRisk(news, sentiment, technical) {
  const signals = [];
  let buyScore = 0, sellScore = 0;
  
  // Check if data available
  const hasTechnical = technical.current && technical.current > 0;
  
  // News contribution
  if (news.bias === "bullish") buyScore += 2;
  else if (news.bias === "bearish") sellScore += 2;
  
  // Sentiment contribution
  if (sentiment.sentiment === "risk-on") buyScore += 2;
  else if (sentiment.sentiment === "risk-off") sellScore += 2;
  
  // Technical contribution (only if data available)
  if (hasTechnical) {
    if (technical.bias === "bullish") buyScore += 3;
    else if (technical.bias === "bearish") sellScore += 3;
    
    // RSI extremes
    if (technical.rsi > 75) { sellScore += 2; signals.push("RSI overbought"); }
    else if (technical.rsi < 25) { buyScore += 2; signals.push("RSI oversold"); }
  } else {
    signals.push("Technical data unavailable");
  }
  
  // Determine action
  let action = "Wait";
  if (buyScore > sellScore + 2) action = "Buy Bias";
  else if (sellScore > buyScore + 2) action = "Sell Bias";
  else if (Math.abs(buyScore - sellScore) <= 2) action = "No Trade";
  
  // Risk warnings
  const warnings = [];
  if (hasTechnical) {
    if (technical.rsi > 70) warnings.push("Overbought - high pullback risk");
    if (technical.rsi < 30) warnings.push("Oversold - could go lower");
  }
  if (Math.abs(buyScore - sellScore) < 2) warnings.push("Conflicting signals - low conviction");
  
  // Buy zone / invalidation (only if technical data available)
  const current = technical.current;
  const support = technical.levels?.support;
  const resistance = technical.levels?.resistance;
  
  const invalidation = current
    ? (technical.trend === "bullish" 
        ? (support ? support * 0.97 : current * 0.95)
        : current * 0.98)
    : null;
  
  return {
    action,
    signals,
    warnings,
    buyZone: action === "Buy Bias" && support && current
      ? `${(support).toFixed(0)} - ${current.toFixed(0)}`
      : null,
    invalidation: invalidation ? `${invalidation.toFixed(0)}` : "N/A",
    score: { buy: buyScore, sell: sellScore },
  };
}

// ============ ORCHESTRATOR ============

let lastRequestTime = 0;
const REQUEST_DELAY = 2500; // 2.5s between requests (CoinGecko free tier limit)

async function rateLimitedGet(fn) {
  const now = Date.now();
  const wait = Math.max(0, REQUEST_DELAY - (now - lastRequestTime));
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  lastRequestTime = Date.now();
  return fn();
}

async function analyzeCrypto(coin = "BTC", mode = "quick") {
  const coinUpper = coin.toUpperCase();
  const asset = ASSETS[coinUpper.toLowerCase()];
  if (!asset) return { error: `Unknown coin: ${coin}. Support BTC, ETH only.` };
  
  // Sequential fetch to avoid rate limits
  const news = await rateLimitedGet(() => getNews(coinUpper));
  const sentiment = await rateLimitedGet(() => getSentiment(coinUpper));
  const technical = await rateLimitedGet(() => getTechnical(coinUpper));
  
  // Risk decision
  const risk = analyzeRisk(news, sentiment, technical);
  
  const current = technical.current;
  const support = technical.levels?.support;
  const resistance = technical.levels?.resistance;
  
  const result = {
    coin: asset.name,
    price: current,
    trend: technical.trend,
    bias: risk.action.includes("Buy") ? "bullish" : risk.action.includes("Sell") ? "bearish" : "neutral",
    catalyst: `${news.bias} news, ${sentiment.sentiment} sentiment`,
    levels: technical.levels,
    action: risk.action,
    risk: risk.warnings[0] || "Normal",
    entryZone: support && current ? `${support.toFixed(0)} - ${current.toFixed(0)}` : null,
    stopLoss: risk.invalidation,
    target: resistance?.toFixed(0) || null,
    invalidation: risk.invalidation,
    reasoning: `${technical.reasoning} | ${sentiment.reasoning}`,
  };
  
  // Deep mode adds more detail
  if (mode === "deep") {
    result.news = news.news.slice(0, 3);
    result.signals = risk.signals;
    result.scores = risk.score;
  }
  
  return { ...result, _technical: technical };
}

async function shouldBuy(coin = "BTC", text = "") {
  const coinUpper = coin.toUpperCase();
  const asset = ASSETS[coinUpper.toLowerCase()];
  if (!asset) return { error: `Unknown coin: ${coin}. Support BTC, ETH only.` };
  
  // Analyze market data
  const news = await rateLimitedGet(() => getNews(coinUpper));
  const sentiment = await rateLimitedGet(() => getSentiment(coinUpper));
  const technical = await rateLimitedGet(() => getTechnical(coinUpper));
  
  const risk = analyzeRisk(news, sentiment, technical);
  const current = technical.current;
  const support = technical.levels?.support;
  const resistance = technical.levels?.resistance;
  
  // Check for scenario questions - pass sentiment & news for confidence
  const scenario = analyzeScenario(technical, text, sentiment, news);
  
  const decision = risk.action;
  const bias = scenario?.bias || (risk.action.includes("Buy") ? "bullish" : risk.action.includes("Sell") ? "bearish" : "neutral");
  
  return {
    coin: asset.name,
    price: current,
    decision,
    bias,
    // Real entry zone range
    entryZone: support && current 
      ? `${(support * 0.99).toFixed(0)} - ${Math.min(current, resistance || current * 1.02).toFixed(0)}`
      : null,
    stopLoss: risk.invalidation,
    target: resistance?.toFixed(0) || null,
    invalidation: risk.invalidation,
    risk: risk.warnings[0] || "Normal",
    reasoning: `${technical.reasoning} | ${sentiment.reasoning}`,
    scenarioData: scenario,
  };
}

// Uncomment for debugging
// const DEBUG = true;
// const log = (...args) => DEBUG && console.log(...args);
// const error = (...args) => DEBUG && console.error(...args);

// ============ SCENARIO ENGINE ============

// Calculate dynamic confidence based on multiple factors
function calculateConfidence(technical, sentiment, news, scenarioType) {
  let confidence = 50; // Base
  
  // RSI factor (0-20 points) - extreme values = higher conviction
  const rsi = technical.rsi || 50;
  if (rsi >= 30 && rsi <= 70) confidence += 10; // Normal zone
  else if (rsi < 30 || rsi > 70) confidence += 15; // Extreme - higher conviction
  else confidence -= 10; // Very extreme - caution
  
  // Trend alignment (0-20 points)
  if (technical.trend === "bullish" && scenarioType === "breakout") confidence += 20;
  else if (technical.trend === "bearish" && scenarioType === "breakdown") confidence += 20;
  else if (technical.trend !== "neutral") confidence += 5; // Some alignment
  
  // Sentiment contribution (0-15 points)
  if (sentiment.sentiment === "risk-on") confidence += 10;
  else if (sentiment.sentiment === "risk-off") confidence += 5;
  
  // News catalyst (0-10 points)
  if (news.bias === "bullish" && scenarioType === "breakout") confidence += 10;
  else if (news.bias === "bearish" && scenarioType === "breakdown") confidence += 10;
  else if (news.bias !== "neutral") confidence += 3;
  
  // Volatility factor (0-5 points)
  if (technical.current && technical.levels?.support && technical.levels?.resistance) {
    const range = (technical.levels.resistance - technical.levels.support) / technical.current;
    if (range < 0.05) confidence += 5; // Tight range = higher confidence
    else if (range > 0.10) confidence -= 5; // Wide range = lower confidence
  }
  
  return Math.max(20, Math.min(95, confidence)); // Clamp 20-95
}

function analyzeScenario(technical, text, sentiment, news) {
  const current = technical.current;
  const support = technical.levels?.support;
  const resistance = technical.levels?.resistance;
  
  if (!current) return null;
  
  const lower = text.toLowerCase();
  const confidence = calculateConfidence(technical, sentiment, news, "generic");
  
  // Detect scenario type
  let scenarioType = null;
  let targetLevel = null;
  let invalidationLevel = null;
  let action = null;
  let actionType = "wait_now"; // "wait_now" vs "buy_on_confirmation"
  let bias = "neutral";
  
  // Breakout scenarios - FLIP TO BULLISH
  if (/break(out|up|ting)|碎|突破/i.test(text) || /above|over|break.*(\d+)/i.test(lower)) {
    scenarioType = "breakout";
    const levelMatch = text.match(/(\d+[\.,]?\d*)[kK]/);
    if (levelMatch) {
      targetLevel = parseFloat(levelMatch[1]) * 1000;
    } else {
      const numMatch = text.match(/break.*?(\d+[\.,]?\d*)|above.*?(\d+[\.,]?\d*)/i);
      if (numMatch) targetLevel = parseFloat(numMatch[1] || numMatch[2]) * (numMatch[0].includes('k') ? 1000 : 1);
    }
    
    // REAL breakout above resistance = BULLISH flip
    if (targetLevel && current >= targetLevel * 0.99) {
      bias = "bullish";
      action = "Buy on confirmation";
      actionType = "buy_on_confirmation";
    } else if (current > (support || current)) {
      bias = "bullish"; // Already above support
      action = targetLevel ? "Wait for break above" : "Wait for confirmation";
      actionType = "buy_on_confirmation";
    } else {
      bias = "neutral";
      action = "Wait for break";
      actionType = "wait_now";
    }
    
    // Calculate next resistance target
    if (!targetLevel && resistance) {
      targetLevel = resistance;
    }
    
    invalidationLevel = support || (current * 0.97);
    
  } else if (/break(down|out bearish)|below|under/i.test(text) || /drop|fall|crash/i.test(lower)) {
    scenarioType = "breakdown";
    const levelMatch = text.match(/(\d+[\.,]?\d*)[kK]/);
    if (levelMatch) {
      targetLevel = parseFloat(levelMatch[1]) * 1000;
    }
    
    // REAL breakdown below support = BEARISH flip
    if (targetLevel && current <= targetLevel * 1.01) {
      bias = "bearish";
      action = "Short on confirmation";
      actionType = "sell_on_confirmation";
    } else {
      bias = "bearish";
      action = "Wait for breakdown";
      actionType = "wait_now";
    }
    
    invalidationLevel = resistance || (current * 1.03);
    
  } else if (/stop\s*loss|stoploss|sl/i.test(lower) || /where.*(stop|exit)|risk/i.test(lower)) {
    scenarioType = "stop_loss";
    
    // Calculate stop loss based on structure
    if (technical.trend === "bullish") {
      invalidationLevel = support || (current * 0.97);
      action = `Place below ${(support || current * 0.97).toFixed(0)}`;
      actionType = "wait_now";
    } else if (technical.trend === "bearish") {
      invalidationLevel = resistance || (current * 1.03);
      action = `Place above ${(resistance || current * 1.03).toFixed(0)}`;
      actionType = "wait_now";
    } else {
      invalidationLevel = current * 0.97;
      action = `Volatility-based: ${(current * 0.97).toFixed(0)}`;
      actionType = "wait_now";
    }
    
    bias = technical.bias || "neutral";
    
  } else if (/buy\s*zone|entry|avg|average| DCA |dollar-cost/i.test(lower)) {
    scenarioType = "buy_zone";
    
    // REAL buy zone range - support to current with buffer
    if (support) {
      targetLevel = support;
      // Entry zone = support level with buffer zone below
      invalidationLevel = support * 0.97;
      action = confidence > 70 ? "Accumulate here" : "Wait for more clarity";
      actionType = confidence > 70 ? "buy_on_confirmation" : "wait_now";
      bias = "bullish";
    } else {
      targetLevel = current * 0.98;
      invalidationLevel = current * 0.95;
      action = "Wait for dip to support";
      actionType = "wait_now";
      bias = "neutral";
    }
    
  } else if (/if.*then|scenario|what if/i.test(lower)) {
    scenarioType = "conditional";
    action = "Wait for setup";
    actionType = "wait_now";
    bias = technical.bias || "neutral";
    invalidationLevel = support || (current * 0.97);
  }
  
  if (!scenarioType) return null;
  
  // Calculate retest scenario
  let retestScenario = null;
  if (scenarioType === "breakout" && targetLevel && current) {
    const pullbackZone = targetLevel * 0.985; // 1.5% retest zone
    retestScenario = {
      zone: pullbackZone.toFixed(0),
      type: "retest entry opportunity",
      action: confidence > 60 ? "Enter on retest" : "Wait"
    };
  }
  
  // Dynamic confidence for this scenario
  const scenarioConfidence = calculateConfidence(technical, sentiment, news, scenarioType);
  
  return {
    scenario: scenarioType,
    bias,
    action,
    actionType, // "wait_now" or "buy_on_confirmation" or "sell_on_confirmation"
    target: targetLevel ? targetLevel.toFixed(0) : resistance?.toFixed(0) || "N/A",
    invalidation: invalidationLevel?.toFixed(0) || "N/A",
    // REAL entry zone range: support level to resistance with buffer
    entryZone: support 
      ? `${(support * 0.99).toFixed(0)} - ${Math.min(current, resistance || current * 1.02).toFixed(0)}`
      : `${(current * 0.97).toFixed(0)} - ${(current * 1.01).toFixed(0)}`,
    retest: retestScenario,
    confidence: scenarioConfidence,
  };
}

// ============ STRUCTURED OUTPUT ============

function formatScenario(result) {
  if (!result) return null;
  
  const sd = result.scenarioData;
  const scenarioType = sd?.scenario?.toUpperCase() || 'SCENARIO';
  const confidence = sd?.confidence || 50;
  
  // Action badge based on action type
  let actionBadge = "";
  if (sd?.actionType === "buy_on_confirmation") {
    actionBadge = "📈 BUY ON CONFIRM";
  } else if (sd?.actionType === "sell_on_confirmation") {
    actionBadge = "📉 SELL ON CONFIRM";
  } else {
    actionBadge = "⏸️ WAIT NOW";
  }
  
  const lines = [
    `📊 ${result.coin} - ${scenarioType}`,
    `─────────────────`,
    ``,
    `${actionBadge}`,
    ``,
  ];
  
  // Confidence meter
  const confBar = "▓".repeat(Math.round(confidence / 10)) + "░".repeat(10 - Math.round(confidence / 10));
  lines.push(`Confidence: ${confBar} ${confidence}%`);
  lines.push(``);
  
  // Decision & Bias
  lines.push(`🎯 Decision: ${result.decision}`);
  lines.push(`📈 Bias: ${result.bias.toUpperCase()}`);
  lines.push(``);
  
  // Entry zone - real range
  if (result.entryZone) {
    lines.push(`💵 Entry Zone: ${result.entryZone}`);
  }
  
  // Stop loss
  if (result.stopLoss) {
    lines.push(`🛡️ Stop Loss: ${result.stopLoss}`);
  }
  
  // Target
  if (result.target) {
    lines.push(`🎯 Target: ${result.target}`);
  }
  
  // Invalidation
  if (result.invalidation) {
    lines.push(`❌ Invalidation: ${result.invalidation}`);
  }
  
  // Risk
  if (result.risk) {
    lines.push(`⚠️ Risk: ${result.risk}`);
  }
  
  lines.push(``);
  
  // Scenario-specific action
  if (sd?.action) {
    lines.push(`📌 Action: ${sd.action}`);
  }
  
  // Retest scenario
  if (sd?.retest) {
    lines.push(``);
    lines.push(`🔄 Retest Zone: ${sd.retest.zone}`);
    lines.push(`   Strategy: ${sd.retest.action}`);
  }
  
  return lines.join("\n");
}

function formatDecision(result) {
  const lines = [
    `📊 ${result.coin} - Trading Decision`,
    `─────────────────`,
    ``,
    `🎯 Decision: ${result.decision}`,
    `📈 Bias: ${result.bias}`,
    `💵 Entry Zone: ${result.entryZone || "N/A"}`,
    `🛡️ Stop Loss: ${result.stopLoss || "N/A"}`,
    `🎯 Target: ${result.target || "N/A"}`,
    `❌ Invalidation: ${result.invalidation || "N/A"}`,
    `⚠️ Risk: ${result.risk || "Normal"}`,
    ``,
  ];
  
  // Reasoning
  if (result.reasoning) {
    lines.push(`💡 Reasoning:`);
    lines.push(`   ${result.reasoning}`);
  }
  
  return lines.join("\n");
}

// ============ DETECT CRYPTO INTENTS ============

const CONTEXTUAL_TRADING_PATTERNS = [
  // Breakout scenarios
  { pattern: /if.*break[sz]?\s*(\d+[\.,]?\d*)?[kK]?|break[sz]?\s*(\d+[\.,]?\d*)?[kK]?/i, type: "breakout", target: true },
  { pattern: /if.*above|above\s*(\d+[\.,]?\d*)?[kK]?/i, type: "breakout", target: true },
  { pattern: /break(out|up|ting)|breakout/gi, type: "breakout" },
  
  // Breakdown scenarios
  { pattern: /if.*below|below\s*(\d+[\.,]?\d*)?[kK]?/i, type: "breakdown", target: true },
  { pattern: /break(down|out bearish)/i, type: "breakdown" },
  { pattern: /drop.*below|fall.*below|crash/gi, type: "breakdown" },
  
  // Stop loss
  { pattern: /stop\s*loss|stoploss|place.*sl|where.*stop|exit.*(level|point)/i, type: "stop_loss" },
  
  // Buy zone / Entry
  { pattern: /buy\s*zone|entry\s*(zone|point)|accumulate| DCA |dollar-cost/i, type: "buy_zone" },
  
  // Conditional / scenario questions
  { pattern: /if.*then|what\s*if|scenario|conditional/i, type: "scenario" },
  { pattern: /\?$/, type: "question" }, // Any question about price/trading
];

function detectCryptoIntent(text) {
  const lower = text.toLowerCase();
  
  // Coin detection
  const coinMatch = lower.match(/(btc|bitcoin|eth|ethereum|xrp|sol|solana)/i);
  const coin = coinMatch ? coinMatch[1].toLowerCase() : "btc";
  
  // Check contextual trading patterns FIRST
  for (const item of CONTEXTUAL_TRADING_PATTERNS) {
    if (item.pattern.test(text)) {
      return { coin, mode: "scenario", type: item.type, target: item.target };
    }
  }
  
  // Quick mode: "btc now", "eth now"
  if (/now$|sekarang$/i.test(text) || lower === "btc now" || lower === "eth now") {
    return { coin, mode: "quick" };
  }
  
  // Deep mode: "analisa btc", "analysis btc", "deep dive"
  if (/analisa|analysis|deep/i.test(text)) {
    return { coin, mode: "deep" };
  }
  
  // Decision mode: "buy btc?", "should i buy", " сигнал"
  if (/buy|should.*buy| Signal|Signal/i.test(text) || lower.includes("beli")) {
    return { coin, mode: "decision" };
  }
  
  // Scenario mode: trading questions with ?
  if (/\?/i.test(text) && /price|level|support|resistance|trend|target|buy|sell/i.test(lower)) {
    return { coin, mode: "scenario" };
  }
  
  return null;
}

// ============ FORMAT OUTPUT ============

function formatQuick(result) {
  const price = result.price ? `${result.price.toLocaleString()}` : "N/A";
  const support = result.levels?.support ? `${result.levels.support.toFixed(0)}` : "N/A";
  const resistance = result.levels?.resistance ? `${result.levels.resistance.toFixed(0)}` : "N/A";
  
  return [
    `📊 ${result.coin}`,
    `Price: ${price}`,
    `Trend: ${result.trend}`,
    `Bias: ${result.action}`,
    `Levels: S${support} | R${resistance}`,
    `Risk: ${result.risk}`,
  ].join("\n");
}

function formatDeep(result) {
  const price = result.price ? `${result.price.toLocaleString()}` : "N/A";
  const support = result.levels?.support ? `${result.levels.support.toFixed(0)}` : "N/A";
  const resistance = result.levels?.resistance ? `${result.levels.resistance.toFixed(0)}` : "N/A";
  
  let output = [
    `📊 ${result.coin} - Deep Analysis`,
    `─────────────────`,
    `💰 Price: ${price}`,
    `📈 Trend: ${result.trend} | ${result.bias}`,
    `🎯 Catalyst: ${result.catalyst}`,
    `📊 Levels:`,
    `  Support: ${support}`,
    `  Resistance: ${resistance}`,
    ``,
    `🎯 Action: **${result.action}**`,
    `⚠️ Risk: ${result.risk}`,
    result.buyZone ? `💵 Buy Zone: ${result.buyZone}` : null,
    result.invalidation !== "N/A" ? `❌ Invalidation: ${result.invalidation}` : null,
    ``,
    `🔍 Technical: ${result.reasoning || "N/A"}`,
  ].filter(Boolean).join("\n");
  
  if (result.news?.length) {
    output += `\n\n📰 Latest News:\n${result.news.map(n => `• ${n.title}`).join("\n")}`;
  }
  
  return output;
}

// ============ HANDLER ============

async function handleCryptoRequest(text) {
  try {
    const intent = detectCryptoIntent(text);
    if (!intent) return null;
    
    const { coin, mode } = intent;
    
    // Scenario mode - contextual trading questions
    if (mode === "scenario" || mode === "decision") {
      const result = await shouldBuy(coin, text);
      if (result.error) return result.error;
      
      if (result.scenarioData) {
        return formatScenario(result);
      }
      return formatDecision(result);
    }
    
    const result = await analyzeCrypto(coin, mode === "deep" ? "deep" : "quick");
    if (result.error) return result.error;
    
    return mode === "deep" ? formatDeep(result) : formatQuick(result);
  } catch (error) {
    console.error('[CRYPTO] Error:', error.message);
    return `Error: ${error.message}`;
  }
}

// ============ EXPORTS ============

module.exports = {
  handleCryptoRequest,
  detectCryptoIntent,
  analyzeCrypto,
  shouldBuy,
  formatQuick,
  formatDeep,
};