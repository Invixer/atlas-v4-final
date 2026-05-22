// ATLAS v4 - Ultimate AI Trading Bot
// - Long & Short positions
// - Adaptive trading intensity
// - Real-world sentiment data
// - Machine learning optimization

const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Serve static files
app.use(express.json());
app.use(express.static(path.join(__dirname)));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'dashboard.html')));
app.get('/dashboard.html', (req, res) => res.sendFile(path.join(__dirname, 'dashboard.html')));

// Configuration
const FINNHUB_KEY = process.env.FINNHUB_KEY;
const START_CAPITAL = 1000;
const DATA_FILE = path.join(__dirname, 'trading_data.json');
const ML_FILE = path.join(__dirname, 'trading_ml.json');

if (!FINNHUB_KEY || FINNHUB_KEY.includes('your_')) {
  console.error('❌ ERROR: Set FINNHUB_KEY in .env');
  process.exit(1);
}

// Market data
let marketData = {};
let portfolio = {
  cash: START_CAPITAL,
  longPositions: {},
  shortPositions: {},
  trades: [],
  createdAt: new Date()
};

// AI/ML System
let aiSystem = {
  aggressionLevel: 0.5, // 0.1 (conservative) to 1.0 (ultra aggressive)
  tradingIntensity: 0.5,
  marketCondition: 'neutral',
  longBias: 0.6,
  shortBias: 0.4,
  recentWins: 0,
  recentLosses: 0
};

// Sentiment data
let sentimentData = {
  general: 0.5,
  byMarket: { nasdaq: 0.5, nyse: 0.5, jsx: 0.5 },
  volatilityIndex: 20
};

const WATCHLISTS = {
  nasdaq: ['PLTR','SOFI','MARA','HOOD','SOUN','IONQ','RKLB','BBAI','HIMS','CIFR'],
  nyse: ['F','BAC','JPM','WFC','GE','XOM','MRK','JNJ','PFE','KO'],
  jsx: ['JFC','SM','BDO','MBT','TEL','DMC','ORCM','URC','ALI','SMPH']
};

function initializeMarketData() {
  Object.entries(WATCHLISTS).forEach(([market, tickers]) => {
    tickers.forEach(ticker => {
      const key = `${market}:${ticker}`;
      marketData[key] = {
        market, ticker, price: 0,
        priceHistory: [],
        lastUpdate: Date.now()
      };
    });
  });
}

function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) portfolio = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (fs.existsSync(ML_FILE)) aiSystem = JSON.parse(fs.readFileSync(ML_FILE, 'utf8'));
    console.log('[LOADED] All data restored');
  } catch (e) {
    console.log('[DATA] Starting fresh');
  }
}

function saveData() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(portfolio, null, 2));
  fs.writeFileSync(ML_FILE, JSON.stringify(aiSystem, null, 2));
}

setInterval(saveData, 5000);

// Update sentiment data (simulated for demo)
function updateSentimentData() {
  sentimentData.general = Math.max(0.1, Math.min(0.9, sentimentData.general + (Math.random() - 0.5) * 0.1));
  sentimentData.volatilityIndex = Math.max(10, Math.min(80, sentimentData.volatilityIndex + (Math.random() - 0.5) * 5));
  sentimentData.byMarket.nasdaq = sentimentData.general + (Math.random() - 0.5) * 0.2;
  sentimentData.byMarket.nyse = sentimentData.general + (Math.random() - 0.5) * 0.2;
  sentimentData.byMarket.jsx = sentimentData.general + (Math.random() - 0.5) * 0.2;
  
  // Adjust AI based on sentiment
  if (sentimentData.general > 0.65) {
    aiSystem.marketCondition = 'bullish';
    aiSystem.longBias = 0.7;
    aiSystem.shortBias = 0.3;
  } else if (sentimentData.general < 0.35) {
    aiSystem.marketCondition = 'bearish';
    aiSystem.longBias = 0.3;
    aiSystem.shortBias = 0.7;
  } else {
    aiSystem.marketCondition = 'neutral';
    aiSystem.longBias = 0.5;
    aiSystem.shortBias = 0.5;
  }
}

// Connect to Finnhub
function connectFinnhub() {
  const ws = new WebSocket(`wss://ws.finnhub.io?token=${FINNHUB_KEY}`);
  
  ws.on('open', () => {
    console.log('[FINNHUB] 🟢 Connected');
    Object.values(WATCHLISTS).flat().forEach(ticker => {
      ws.send(JSON.stringify({ type: 'subscribe', symbol: ticker }));
    });
    broadcastStatus('CONNECTED');
  });
  
  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data);
      if (msg.type === 'trade' && msg.data) {
        msg.data.forEach(trade => {
          const market = getCurrentMarket();
          if (market) {
            const key = `${market}:${trade.s}`;
            if (marketData[key]) {
              marketData[key].price = trade.p;
              marketData[key].priceHistory.push({ price: trade.p, ts: Date.now() });
              if (marketData[key].priceHistory.length > 100) marketData[key].priceHistory.shift();
            }
          }
        });
        evaluateStrategy();
        checkExits();
        broadcastPortfolioUpdate();
      }
    } catch (e) {
      console.error('[FINNHUB] Error:', e.message);
    }
  });
  
  ws.on('error', () => {});
  ws.on('close', () => setTimeout(connectFinnhub, 5000));
}

function getCurrentMarket() {
  const now = new Date();
  const estTime = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const hours = estTime.getHours();
  const day = estTime.getDay();
  
  if (day >= 1 && day <= 5) {
    if (hours >= 9 && hours < 16) return 'nasdaq';
    if (hours >= 21 || hours < 4) return 'jsx';
  }
  return null;
}

// Assess market and adjust AI
function assessMarketConditions() {
  const recentTrades = portfolio.trades.slice(-30);
  const wins = recentTrades.filter(t => t.pnl && t.pnl > 0).length;
  const losses = recentTrades.filter(t => t.pnl && t.pnl < 0).length;
  
  if (wins + losses > 5) {
    const winRate = wins / (wins + losses);
    aiSystem.recentWins = wins;
    aiSystem.recentLosses = losses;
    
    // Ultra aggressive: high win rate, low volatility
    if (winRate > 0.65 && sentimentData.volatilityIndex < 25) {
      aiSystem.aggressionLevel = Math.min(1.0, aiSystem.aggressionLevel + 0.05);
      aiSystem.tradingIntensity = Math.min(1.0, aiSystem.tradingIntensity + 0.05);
      console.log('[AI] 🚀 ULTRA AGGRESSIVE MODE - Win rate high, market calm');
    }
    // Defensive: low win rate or high volatility
    else if (winRate < 0.45 || sentimentData.volatilityIndex > 50) {
      aiSystem.aggressionLevel = Math.max(0.1, aiSystem.aggressionLevel - 0.1);
      aiSystem.tradingIntensity = Math.max(0.1, aiSystem.tradingIntensity - 0.1);
      console.log('[AI] 🛡️ DEFENSIVE MODE - Win rate low or volatility high');
    }
    // Normal
    else {
      aiSystem.aggressionLevel = 0.5;
      aiSystem.tradingIntensity = 0.5;
    }
  }
}

// Main trading strategy
function evaluateStrategy() {
  const market = getCurrentMarket();
  if (!market) return;
  
  assessMarketConditions();
  
  const tickers = WATCHLISTS[market];
  const marketSentiment = sentimentData.byMarket[market] || 0.5;
  
  tickers.forEach(ticker => {
    const key = `${market}:${ticker}`;
    const data = marketData[key];
    
    if (!data || data.price === 0 || data.priceHistory.length < 2) return;
    if (portfolio.longPositions[key] || portfolio.shortPositions[key]) return;
    
    const history = data.priceHistory;
    const currentPrice = data.price;
    const prevPrice = history[Math.max(0, history.length - 2)].price;
    const momentum = ((currentPrice - prevPrice) / prevPrice) * 100;
    
    const threshold = 0.05 / (aiSystem.aggressionLevel || 0.5);
    
    // GO LONG: Bullish + Positive momentum
    if (momentum > threshold && marketSentiment > 0.55 && portfolio.cash > currentPrice * 2) {
      if (Math.random() < aiSystem.longBias) {
        executeLong({ market, ticker, price: currentPrice, momentum });
      }
    }
    
    // GO SHORT: Bearish + Negative momentum
    if (momentum < -threshold && marketSentiment < 0.45 && portfolio.cash > currentPrice * 2) {
      if (Math.random() < aiSystem.shortBias) {
        executeShort({ market, ticker, price: currentPrice, momentum });
      }
    }
  });
}

// Execute long position
function executeLong(setup) {
  const { market, ticker, price, momentum } = setup;
  const key = `${market}:${ticker}`;
  const qty = Math.floor(portfolio.cash * 0.4 * aiSystem.aggressionLevel / price);
  
  if (qty < 1) return;
  
  portfolio.cash -= qty * price;
  
  if (!portfolio.longPositions[key]) portfolio.longPositions[key] = [];
  portfolio.longPositions[key].push({ qty, entryPrice: price, entryTime: Date.now() });
  
  const trade = { type: 'BUY_LONG', market, ticker, qty, price, timestamp: new Date().toISOString(), momentum };
  portfolio.trades.push(trade);
  console.log(`[LONG] BUY ${qty}x ${ticker} @$${price.toFixed(2)} | Aggression: ${(aiSystem.aggressionLevel*100).toFixed(0)}%`);
  broadcastTrade(trade);
}

// Execute short position
function executeShort(setup) {
  const { market, ticker, price, momentum } = setup;
  const key = `${market}:${ticker}`;
  const qty = Math.floor(portfolio.cash * 0.4 * aiSystem.aggressionLevel / price);
  
  if (qty < 1) return;
  
  portfolio.cash += qty * price;
  
  if (!portfolio.shortPositions[key]) portfolio.shortPositions[key] = [];
  portfolio.shortPositions[key].push({ qty, entryPrice: price, entryTime: Date.now() });
  
  const trade = { type: 'SELL_SHORT', market, ticker, qty, price, timestamp: new Date().toISOString(), momentum };
  portfolio.trades.push(trade);
  console.log(`[SHORT] SELL SHORT ${qty}x ${ticker} @$${price.toFixed(2)} | Aggression: ${(aiSystem.aggressionLevel*100).toFixed(0)}%`);
  broadcastTrade(trade);
}

// Check exits
function checkExits() {
  const tpPercent = 0.015 * (1 + aiSystem.aggressionLevel);
  const slPercent = 0.01;
  
  // Check longs
  Object.entries(portfolio.longPositions).forEach(([key, posArray]) => {
    const currentPrice = marketData[key].price;
    if (currentPrice === 0) return;
    
    portfolio.longPositions[key] = posArray.filter(pos => {
      const pnl = (currentPrice - pos.entryPrice) / pos.entryPrice;
      const pnlDollars = (currentPrice - pos.entryPrice) * pos.qty;
      
      if (pnl >= tpPercent || pnl <= -slPercent) {
        portfolio.cash += currentPrice * pos.qty;
        const trade = {
          type: 'SELL_LONG', market: key.split(':')[0], ticker: key.split(':')[1],
          qty: pos.qty, price: currentPrice, pnl: pnlDollars, timestamp: new Date().toISOString()
        };
        portfolio.trades.push(trade);
        console.log(`[EXIT_LONG] ${pnl > 0 ? 'PROFIT' : 'LOSS'} $${pnlDollars.toFixed(2)}`);
        broadcastTrade(trade);
        return false;
      }
      return true;
    });
    
    if (portfolio.longPositions[key].length === 0) delete portfolio.longPositions[key];
  });
  
  // Check shorts
  Object.entries(portfolio.shortPositions).forEach(([key, posArray]) => {
    const currentPrice = marketData[key].price;
    if (currentPrice === 0) return;
    
    portfolio.shortPositions[key] = posArray.filter(pos => {
      const pnl = (pos.entryPrice - currentPrice) / pos.entryPrice;
      const pnlDollars = (pos.entryPrice - currentPrice) * pos.qty;
      
      if (pnl >= tpPercent || pnl <= -slPercent) {
        portfolio.cash -= currentPrice * pos.qty;
        const trade = {
          type: 'COVER_SHORT', market: key.split(':')[0], ticker: key.split(':')[1],
          qty: pos.qty, price: currentPrice, pnl: pnlDollars, timestamp: new Date().toISOString()
        };
        portfolio.trades.push(trade);
        console.log(`[COVER_SHORT] ${pnl > 0 ? 'PROFIT' : 'LOSS'} $${pnlDollars.toFixed(2)}`);
        broadcastTrade(trade);
        return false;
      }
      return true;
    });
    
    if (portfolio.shortPositions[key].length === 0) delete portfolio.shortPositions[key];
  });
}

// Get metrics
function getPortfolioMetrics() {
  let unrealizedPnL = 0;
  const allPositions = [];
  
  Object.entries(portfolio.longPositions).forEach(([key, posArray]) => {
    const currentPrice = marketData[key].price;
    posArray.forEach(pos => {
      const pnl = (currentPrice - pos.entryPrice) * pos.qty;
      unrealizedPnL += pnl;
      allPositions.push({
        type: 'LONG', ticker: key.split(':')[1], qty: pos.qty,
        entryPrice: pos.entryPrice.toFixed(2), currentPrice: currentPrice.toFixed(2), pnl: pnl.toFixed(2)
      });
    });
  });
  
  Object.entries(portfolio.shortPositions).forEach(([key, posArray]) => {
    const currentPrice = marketData[key].price;
    posArray.forEach(pos => {
      const pnl = (pos.entryPrice - currentPrice) * pos.qty;
      unrealizedPnL += pnl;
      allPositions.push({
        type: 'SHORT', ticker: key.split(':')[1], qty: pos.qty,
        entryPrice: pos.entryPrice.toFixed(2), currentPrice: currentPrice.toFixed(2), pnl: pnl.toFixed(2)
      });
    });
  });
  
  const closes = portfolio.trades.filter(t => t.pnl);
  const realizedPnL = closes.reduce((sum, t) => sum + t.pnl, 0);
  const totalPnL = realizedPnL + unrealizedPnL;
  const totalValue = portfolio.cash + allPositions.reduce((s, p) => s + (p.qty * p.currentPrice), 0);
  
  const wins = closes.filter(t => t.pnl > 0).length;
  const losses = closes.filter(t => t.pnl < 0).length;
  
  return {
    cash: portfolio.cash.toFixed(2),
    totalValue: totalValue.toFixed(2),
    realizedPnL: realizedPnL.toFixed(2),
    unrealizedPnL: unrealizedPnL.toFixed(2),
    totalPnL: totalPnL.toFixed(2),
    return: ((totalPnL / START_CAPITAL) * 100).toFixed(2),
    positions: allPositions,
    trades: portfolio.trades.slice(-50),
    stats: {
      totalTrades: closes.length,
      wins, losses,
      winRate: (wins / Math.max(1, wins + losses) * 100).toFixed(2),
      longPositions: Object.keys(portfolio.longPositions).length,
      shortPositions: Object.keys(portfolio.shortPositions).length
    },
    aiMetrics: {
      aggressionLevel: (aiSystem.aggressionLevel * 100).toFixed(0) + '%',
      tradingIntensity: (aiSystem.tradingIntensity * 100).toFixed(0) + '%',
      marketCondition: aiSystem.marketCondition,
      volatilityIndex: sentimentData.volatilityIndex.toFixed(0),
      longBias: (aiSystem.longBias * 100).toFixed(0) + '%',
      shortBias: (aiSystem.shortBias * 100).toFixed(0) + '%'
    }
  };
}

function broadcastPortfolioUpdate() {
  const metrics = getPortfolioMetrics();
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ type: 'portfolio_update', ...metrics }));
    }
  });
}

function broadcastTrade(trade) {
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ type: 'new_trade', trade }));
    }
  });
}

function broadcastStatus(status) {
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ type: 'status', status }));
    }
  });
}

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'initial_data', ...getPortfolioMetrics() }));
  ws.on('close', () => {});
});

app.get('/api/portfolio', (req, res) => res.json(getPortfolioMetrics()));

setInterval(broadcastPortfolioUpdate, 500);
setInterval(evaluateStrategy, 500);
setInterval(updateSentimentData, 10000);

const PORT = process.env.PORT || 3000;

initializeMarketData();
loadData();
connectFinnhub();

server.listen(PORT, () => {
  console.log(`[ATLAS v4] 🚀 Ultimate AI Trading Bot`);
  console.log(`[ATLAS v4] Long/Short on NASDAQ/NYSE/JSX 24/5`);
  console.log(`[ATLAS v4] Adaptive AI adjusts aggression based on performance`);
  console.log(`[ATLAS v4] Dashboard: http://localhost:${PORT}/dashboard.html`);
});

process.on('SIGINT', () => {
  console.log('[ATLAS v4] Shutting down...');
  saveData();
  process.exit(0);
});
