/* FX Signal Desk — browser port of the PowerShell daily engine.
 *
 * Same rules, indicators, costs and event-driven backtest as fx-signals
 * (lib/Indicators.ps1, lib/Strategy.ps1, Get-ForexSignal.ps1). Everything is
 * computed locally; no data leaves the page.
 */
(function (global) {
  "use strict";

  var CONFIG = {
    history: "5y",
    interval: "1d",
    entryMode: "ema",
    breakoutBars: 20,
    strategy: {
      emaFast: 20,
      emaSlow: 50,
      emaTrend: 200,
      rsiPeriod: 14,
      rsiLongMin: 0,
      rsiLongMax: 100,
      rsiShortMin: 0,
      rsiShortMax: 100,
      atrPeriod: 14,
      adxPeriod: 14,
      adxMin: 0,
      stopAtr: 3.0,
      targetAtr: 3.0,
      trailEma: 20,
      trailAtr: 0,
      maxHoldBars: 120,
      entryMode: "ema",
      breakoutBars: 20
    },
    account: { size: 10000, riskPerTrade: 0.01, maxLeverage: 10 },
    costs: { spreadPips: 1.2, slippagePips: 0.3 },
    watch: { approachAtr: 0.25 }
  };

  var ORDER = ["XAUUSD", "BTCUSD", "ETHUSD", "WTIUSD"];

  var INSTRUMENTS = {
    XAUUSD: {
      pair: "XAUUSD",
      pretty: "XAU/USD",
      name: "Gold",
      yahoo: "GC=F",
      cnbc: "@GC.1",
      sourceShort: "COMEX futures",
      kind: "proxy",
      pip: 0.1,
      contract: 100,
      unit: "oz",
      unitDecimals: 2,
      spreadPips: 3.0,
      slippagePips: 1.0,
      note: "COMEX gold futures front month (GC=F) stands in for spot XAU/USD. Tracks spot within a few dollars; levels can differ slightly from a broker's spot feed."
    },
    BTCUSD: {
      pair: "BTCUSD",
      pretty: "BTC/USD",
      name: "Bitcoin",
      yahoo: "BTC-USD",
      cnbc: "BTC=",
      sourceShort: "Spot · 24/7",
      kind: "crypto",
      pip: 1.0,
      contract: 1,
      unit: "BTC",
      unitDecimals: 4,
      spreadPips: 15.0,
      slippagePips: 5.0,
      note: "Yahoo spot Bitcoin (BTC-USD), 24/7 UTC daily bars. 1 lot = 1 BTC; 1 pip = $1. Crypto CFD spreads, funding and minimum lot sizes vary widely - check your broker."
    },
    ETHUSD: {
      pair: "ETHUSD",
      pretty: "ETH/USD",
      name: "Ethereum",
      yahoo: "ETH-USD",
      cnbc: "ETH=",
      sourceShort: "Spot · 24/7",
      kind: "crypto",
      pip: 0.1,
      contract: 1,
      unit: "ETH",
      unitDecimals: 4,
      spreadPips: 20.0,
      slippagePips: 3.0,
      note: "Yahoo spot Ethereum (ETH-USD), 24/7 UTC daily bars. 1 lot = 1 ETH; 1 pip = $0.10. Crypto CFD spreads, funding and minimum lot sizes vary widely - check your broker."
    },
    WTIUSD: {
      pair: "WTIUSD",
      pretty: "WTI/USD",
      name: "WTI crude oil",
      yahoo: "CL=F",
      cnbc: "@CL.1",
      sourceShort: "NYMEX futures",
      kind: "proxy",
      pip: 0.01,
      contract: 1000,
      unit: "bbl",
      unitDecimals: 2,
      spreadPips: 3.0,
      slippagePips: 1.0,
      note: "NYMEX WTI crude futures front month (CL=F) stands in for spot WTI/USD. 1 lot = 1,000 bbl; 1 pip = $0.01/bbl. Rolls can leave small gaps; levels can differ from a broker oil feed."
    }
  };

  function priceDecimals(pip) {
    if (pip >= 0.05) return 2;
    if (pip >= 0.005) return 3;
    return 5;
  }

  function round(value, digits) {
    if (value === null || value === undefined || typeof value !== "number" || !isFinite(value)) return null;
    var p = Math.pow(10, digits);
    return Math.round(value * p) / p;
  }

  function fmt(value, digits) {
    if (typeof value !== "number" || !isFinite(value)) return "-";
    return value.toFixed(digits);
  }

  function nanArray(n) {
    var a = new Array(n);
    for (var i = 0; i < n; i++) a[i] = NaN;
    return a;
  }

  function sma(values, period) {
    var n = values.length;
    var out = nanArray(n);
    if (n < period) return out;
    var sum = 0.0;
    for (var i = 0; i < n; i++) {
      sum += values[i];
      if (i >= period) sum -= values[i - period];
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  }

  function ema(values, period) {
    var n = values.length;
    var out = nanArray(n);
    if (n < period) return out;
    var k = 2.0 / (period + 1.0);
    var seed = 0.0;
    for (var i = 0; i < period; i++) seed += values[i];
    var prev = seed / period;
    out[period - 1] = prev;
    for (var j = period; j < n; j++) {
      prev = ((values[j] - prev) * k) + prev;
      out[j] = prev;
    }
    return out;
  }

  function rsi(values, period) {
    var n = values.length;
    var out = nanArray(n);
    if (n <= period) return out;
    var gain = 0.0;
    var loss = 0.0;
    var i, d;
    for (i = 1; i <= period; i++) {
      d = values[i] - values[i - 1];
      if (d > 0) gain += d;
      else loss -= d;
    }
    var avgG = gain / period;
    var avgL = loss / period;
    out[period] = avgL === 0 ? 100.0 : 100.0 - (100.0 / (1.0 + (avgG / avgL)));
    for (i = period + 1; i < n; i++) {
      d = values[i] - values[i - 1];
      var g = 0.0;
      var l = 0.0;
      if (d > 0) g = d;
      else l = -d;
      avgG = ((avgG * (period - 1)) + g) / period;
      avgL = ((avgL * (period - 1)) + l) / period;
      out[i] = avgL === 0 ? 100.0 : 100.0 - (100.0 / (1.0 + (avgG / avgL)));
    }
    return out;
  }

  function trueRange(high, low, close) {
    var n = close.length;
    var tr = nanArray(n);
    for (var i = 1; i < n; i++) {
      var a = high[i] - low[i];
      var b = Math.abs(high[i] - close[i - 1]);
      var c = Math.abs(low[i] - close[i - 1]);
      tr[i] = Math.max(a, Math.max(b, c));
    }
    return tr;
  }

  function atr(high, low, close, period) {
    var n = close.length;
    var tr = trueRange(high, low, close);
    var out = nanArray(n);
    if (n <= period) return out;
    var sum = 0.0;
    for (var i = 1; i <= period; i++) sum += tr[i];
    var prev = sum / period;
    out[period] = prev;
    for (var j = period + 1; j < n; j++) {
      prev = ((prev * (period - 1)) + tr[j]) / period;
      out[j] = prev;
    }
    return out;
  }

  function adx(high, low, close, period) {
    var n = close.length;
    var plusDI = nanArray(n);
    var minusDI = nanArray(n);
    var adxOut = nanArray(n);
    if (n <= 2 * period) return { plusDI: plusDI, minusDI: minusDI, adx: adxOut };

    var tr = nanArray(n);
    var pdm = nanArray(n);
    var ndm = nanArray(n);
    var i;
    for (i = 1; i < n; i++) {
      tr[i] = Math.max(high[i] - low[i], Math.max(Math.abs(high[i] - close[i - 1]), Math.abs(low[i] - close[i - 1])));
      var up = high[i] - high[i - 1];
      var dn = low[i - 1] - low[i];
      if (up > dn && up > 0) pdm[i] = up;
      else pdm[i] = 0.0;
      if (dn > up && dn > 0) ndm[i] = dn;
      else ndm[i] = 0.0;
    }

    var trS = 0.0, pS = 0.0, nS = 0.0;
    for (i = 1; i <= period; i++) {
      trS += tr[i];
      pS += pdm[i];
      nS += ndm[i];
    }

    var dx = nanArray(n);
    i = period;
    if (trS > 0) {
      plusDI[i] = 100.0 * pS / trS;
      minusDI[i] = 100.0 * nS / trS;
      var sumDI = plusDI[i] + minusDI[i];
      if (sumDI > 0) dx[i] = 100.0 * Math.abs(plusDI[i] - minusDI[i]) / sumDI;
    }
    for (i = period + 1; i < n; i++) {
      trS = trS - (trS / period) + tr[i];
      pS = pS - (pS / period) + pdm[i];
      nS = nS - (nS / period) + ndm[i];
      if (trS > 0) {
        plusDI[i] = 100.0 * pS / trS;
        minusDI[i] = 100.0 * nS / trS;
        sumDI = plusDI[i] + minusDI[i];
        if (sumDI > 0) dx[i] = 100.0 * Math.abs(plusDI[i] - minusDI[i]) / sumDI;
      }
    }

    var firstAdx = 2 * period - 1;
    if (firstAdx < n) {
      var s = 0.0;
      var cnt = 0;
      for (var j = period; j <= firstAdx; j++) {
        if (!isNaN(dx[j])) { s += dx[j]; cnt++; }
      }
      if (cnt > 0) adxOut[firstAdx] = s / cnt;
      for (j = firstAdx + 1; j < n; j++) {
        if (isNaN(dx[j])) adxOut[j] = adxOut[j - 1];
        else adxOut[j] = ((adxOut[j - 1] * (period - 1)) + dx[j]) / period;
      }
    }
    return { plusDI: plusDI, minusDI: minusDI, adx: adxOut };
  }

  function percentileRank(values, value) {
    var cnt = 0, below = 0;
    for (var i = 0; i < values.length; i++) {
      if (isNaN(values[i])) continue;
      cnt++;
      if (values[i] <= value) below++;
    }
    if (cnt === 0) return 50.0;
    return 100.0 * below / cnt;
  }

  function stdDev(values) {
    var n = 0, sum = 0.0, i;
    for (i = 0; i < values.length; i++) {
      if (isNaN(values[i])) continue;
      sum += values[i];
      n++;
    }
    if (n < 2) return 0.0;
    var mean = sum / n;
    var ss = 0.0;
    for (i = 0; i < values.length; i++) {
      if (isNaN(values[i])) continue;
      ss += Math.pow(values[i] - mean, 2);
    }
    return Math.sqrt(ss / (n - 1));
  }

  function indicatorSet(bars, cfg) {
    var n = bars.length;
    var open = new Array(n), high = new Array(n), low = new Array(n), close = new Array(n);
    for (var i = 0; i < n; i++) {
      open[i] = bars[i].open;
      high[i] = bars[i].high;
      low[i] = bars[i].low;
      close[i] = bars[i].close;
    }
    var emaFast = ema(close, cfg.emaFast);
    var emaSlow = ema(close, cfg.emaSlow);
    var emaTrend = ema(close, cfg.emaTrend);
    var rsiVals = rsi(close, cfg.rsiPeriod);
    var atrVals = atr(high, low, close, cfg.atrPeriod);
    var adxSet = adx(high, low, close, cfg.adxPeriod);
    var trailEma = cfg.trailEma > 0 ? ema(close, cfg.trailEma) : null;

    var breakHigh = null, breakLow = null;
    var bb = cfg.breakoutBars ? Number(cfg.breakoutBars) : 0;
    if (bb > 1 && n > bb) {
      breakHigh = nanArray(n);
      breakLow = nanArray(n);
      for (i = bb; i < n; i++) {
        var mx = high[i - bb];
        var mn = low[i - bb];
        for (var j = i - bb + 1; j < i; j++) {
          if (high[j] > mx) mx = high[j];
          if (low[j] < mn) mn = low[j];
        }
        breakHigh[i] = mx;
        breakLow[i] = mn;
      }
    }
    return {
      open: open, high: high, low: low, close: close,
      emaFast: emaFast, emaSlow: emaSlow, emaTrend: emaTrend, trailEma: trailEma,
      rsi: rsiVals, atr: atrVals, adx: adxSet.adx, plusDI: adxSet.plusDI, minusDI: adxSet.minusDI,
      breakHigh: breakHigh, breakLow: breakLow
    };
  }

  function backtest(bars, ind, cfg, costs, instrument) {
    var n = bars.length;
    var pip = instrument.pip;
    var costPrice = (costs.spreadPips + (2.0 * costs.slippagePips)) * pip;
    var riskPerTrade = CONFIG.account.riskPerTrade;

    var o = ind.open, h = ind.high, l = ind.low, c = ind.close;
    var ef = ind.emaFast, es = ind.emaSlow, et = ind.emaTrend;
    var tr = ind.trailEma, rsiV = ind.rsi, adxV = ind.adx, atrV = ind.atr;

    var stopAtr = cfg.stopAtr, targetAtr = cfg.targetAtr, maxHold = cfg.maxHoldBars;
    var trailAtr = cfg.trailAtr || 0.0;
    var rsiLo = cfg.rsiLongMin, rsiHi = cfg.rsiLongMax;
    var rsiSLo = cfg.rsiShortMin, rsiSHi = cfg.rsiShortMax;
    var adxMin = cfg.adxMin;
    var bh = ind.breakHigh, bl = ind.breakLow;
    var entryMode = cfg.entryMode || "ema";

    var equity = 1.0;
    var eqCurve = nanArray(n);
    eqCurve[0] = 1.0;
    var trades = [];
    var pos = null, posLong = false, pendingEntry = null, pendingExit = null;

    for (var i = 1; i < n; i++) {
      // 1. Exit scheduled at the previous close, filled at this open.
      if (pos !== null && pendingExit !== null) {
        var fill = o[i];
        var pnlR = posLong ? (fill - pos.entry) / pos.stopDist : (pos.entry - fill) / pos.stopDist;
        pnlR -= costPrice / pos.stopDist;
        equity = equity * (1.0 + pnlR * riskPerTrade);
        trades.push({
          pair: instrument.pair, side: pos.side, entryDate: pos.entryDate, entry: pos.entry,
          exitDate: bars[i].date, exit: fill, reason: pendingExit.reason, pnlR: pnlR,
          barsHeld: i - pos.entryIndex, stopDist: pos.stopDist, atrEntry: pos.atrEntry
        });
        pos = null;
        pendingExit = null;
      }

      // 2. Entry scheduled at the previous close, filled at this open.
      if (pos === null && pendingEntry !== null) {
        fill = o[i];
        var atrSig = atrV[pendingEntry.signalIndex];
        if (!isNaN(atrSig) && atrSig > 0) {
          var dist = atrSig * stopAtr;
          if (dist > 0) {
            var tgt = NaN;
            if (pendingEntry.long) {
              if (targetAtr > 0) tgt = fill + atrSig * targetAtr;
              pos = {
                side: "LONG", entry: fill, stopDist: dist, stop: fill - dist, target: tgt,
                entryIndex: i, entryDate: bars[i].date, atrEntry: atrSig
              };
              posLong = true;
            } else {
              if (targetAtr > 0) tgt = fill - atrSig * targetAtr;
              pos = {
                side: "SHORT", entry: fill, stopDist: dist, stop: fill + dist, target: tgt,
                entryIndex: i, entryDate: bars[i].date, atrEntry: atrSig
              };
              posLong = false;
            }
          }
        }
        pendingEntry = null;
      }

      // 3. Intrabar stop / target.
      if (pos !== null) {
        var exitPrice = NaN;
        var reason = "";
        if (posLong) {
          if (l[i] <= pos.stop) {
            exitPrice = Math.min(o[i], pos.stop);
            reason = "STOP";
          } else if (h[i] >= pos.target) {
            exitPrice = Math.max(o[i], pos.target);
            reason = "TARGET";
          }
        } else {
          if (h[i] >= pos.stop) {
            exitPrice = Math.max(o[i], pos.stop);
            reason = "STOP";
          } else if (l[i] <= pos.target) {
            exitPrice = Math.min(o[i], pos.target);
            reason = "TARGET";
          }
        }
        if (!isNaN(exitPrice)) {
          pnlR = posLong ? (exitPrice - pos.entry) / pos.stopDist : (pos.entry - exitPrice) / pos.stopDist;
          pnlR -= costPrice / pos.stopDist;
          equity = equity * (1.0 + pnlR * riskPerTrade);
          trades.push({
            pair: instrument.pair, side: pos.side, entryDate: pos.entryDate, entry: pos.entry,
            exitDate: bars[i].date, exit: exitPrice, reason: reason, pnlR: pnlR,
            barsHeld: i - pos.entryIndex, stopDist: pos.stopDist, atrEntry: pos.atrEntry
          });
          pos = null;
          pendingExit = null;
        }
      }

      // 4. Mark-to-market equity.
      if (pos !== null) {
        var unrealR = posLong ? (c[i] - pos.entry) / pos.stopDist : (pos.entry - c[i]) / pos.stopDist;
        eqCurve[i] = equity * (1.0 + unrealR * riskPerTrade);
      } else {
        eqCurve[i] = equity;
      }

      // 5. Decide at the close.
      if (pos !== null) {
        if (trailAtr > 0) {
          var at = atrV[i];
          if (!isNaN(at) && at > 0) {
            if (posLong) {
              var candL = c[i] - trailAtr * at;
              if (candL > pos.stop) pos.stop = candL;
            } else {
              var candS = c[i] + trailAtr * at;
              if (candS < pos.stop) pos.stop = candS;
            }
          }
        }
        if (pendingExit === null) {
          var exitNow = false;
          if (tr !== null) {
            var tv = tr[i];
            if (!isNaN(tv)) {
              if (posLong && c[i] < tv) exitNow = true;
              if (!posLong && c[i] > tv) exitNow = true;
            }
          }
          if (maxHold > 0 && (i - pos.entryIndex) >= maxHold) exitNow = true;
          if (exitNow) {
            var why = "TREND";
            if (maxHold > 0 && (i - pos.entryIndex) >= maxHold) why = "TIME";
            pendingExit = { reason: why };
          }
        }
      } else if (pendingEntry === null && i >= 4) {
        var ci = c[i], efi = ef[i], esi = es[i], eti = et[i], ri = rsiV[i], ai = adxV[i];
        if (entryMode === "breakout") {
          if (bh !== null && !isNaN(bh[i]) && !isNaN(esi) && !isNaN(eti) && !isNaN(ai)) {
            if (ci > bh[i] && esi > eti && ai >= adxMin && ri >= rsiLo && ri <= rsiHi) {
              pendingEntry = { long: true, signalIndex: i };
            } else if (ci < bl[i] && esi < eti && ai >= adxMin && ri >= rsiSLo && ri <= rsiSHi) {
              pendingEntry = { long: false, signalIndex: i };
            }
          }
        } else if (!isNaN(efi) && !isNaN(esi) && !isNaN(eti) && !isNaN(ri) && !isNaN(ai)) {
          var ef3 = ef[i - 3];
          if (ci > eti && efi > esi && ci > efi && efi > ef3 && ri >= rsiLo && ri <= rsiHi && ai >= adxMin) {
            pendingEntry = { long: true, signalIndex: i };
          } else if (ci < eti && efi < esi && ci < efi && efi < ef3 && ri >= rsiSLo && ri <= rsiSHi && ai >= adxMin) {
            pendingEntry = { long: false, signalIndex: i };
          }
        }
      }
    }

    if (isNaN(eqCurve[n - 1])) eqCurve[n - 1] = equity;
    return { equity: eqCurve, trades: trades, position: pos, pendingEntry: pendingEntry, pendingExit: pendingExit, finalEquity: equity, costPrice: costPrice };
  }

  function tradeStats(trades, equity, bars) {
    var stats = {
      trades: 0, wins: 0, losses: 0, winRate: 0.0, profitFactor: 0.0, expectancyR: 0.0,
      avgWinR: 0.0, avgLossR: 0.0, totalReturn: 0.0, cagr: 0.0, maxDD: 0.0, sharpe: 0.0,
      exposure: 0.0, avgHold: 0.0, longTrades: 0, shortTrades: 0, bestR: 0.0, worstR: 0.0
    };
    var n = bars.length;
    var i;
    if (equity && equity.length > 1) {
      var final = equity[n - 1];
      if (isNaN(final)) final = 1.0;
      stats.totalReturn = final - 1.0;
      var years = Math.max(0.25, n / 252.0);
      stats.cagr = final > 0 ? Math.pow(final, 1.0 / years) - 1.0 : -1.0;
      var peak = equity[0];
      var maxDd = 0.0;
      var rets = [];
      var inPos = 0;
      for (i = 1; i < n; i++) {
        if (isNaN(equity[i]) || isNaN(equity[i - 1])) continue;
        if (equity[i] > peak) peak = equity[i];
        if (peak > 0) {
          var dd = (peak - equity[i]) / peak;
          if (dd > maxDd) maxDd = dd;
        }
        if (equity[i - 1] > 0) rets.push((equity[i] / equity[i - 1]) - 1.0);
        if (equity[i] !== equity[i - 1]) inPos++;
      }
      stats.maxDD = maxDd;
      stats.exposure = inPos / Math.max(1, n - 1);
      if (rets.length > 2) {
        var sd = stdDev(rets);
        if (sd > 0) {
          var mean = 0.0;
          for (i = 0; i < rets.length; i++) mean += rets[i];
          mean = mean / rets.length;
          stats.sharpe = (mean / sd) * Math.sqrt(252.0);
        }
      }
    }
    if (!trades || trades.length === 0) return stats;
    stats.trades = trades.length;
    var grossWin = 0.0, grossLoss = 0.0, sumR = 0.0, sumWin = 0.0, sumLoss = 0.0, hold = 0;
    for (i = 0; i < trades.length; i++) {
      var t = trades[i];
      sumR += t.pnlR;
      hold += t.barsHeld;
      if (t.side === "LONG") stats.longTrades++;
      else stats.shortTrades++;
      if (t.pnlR > 0) {
        stats.wins++;
        grossWin += t.pnlR;
        sumWin += t.pnlR;
        if (t.pnlR > stats.bestR) stats.bestR = t.pnlR;
      } else {
        stats.losses++;
        grossLoss += Math.abs(t.pnlR);
        sumLoss += Math.abs(t.pnlR);
        if (t.pnlR < stats.worstR) stats.worstR = t.pnlR;
      }
    }
    stats.winRate = 100.0 * stats.wins / stats.trades;
    stats.profitFactor = grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? Infinity : 0.0);
    stats.expectancyR = sumR / stats.trades;
    if (stats.wins > 0) stats.avgWinR = sumWin / stats.wins;
    if (stats.losses > 0) stats.avgLossR = -(sumLoss / stats.losses);
    stats.avgHold = hold / stats.trades;
    return stats;
  }

  function portfolioStats(results) {
    var ok = results.filter(function (r) { return !r.error; });
    var instCount = ok.length;
    var byDate = {};
    ok.forEach(function (r) {
      var eq = r.equity, bars = r.bars;
      for (var i = 1; i < eq.length; i++) {
        if (isNaN(eq[i]) || isNaN(eq[i - 1]) || eq[i - 1] <= 0) continue;
        var d = bars[i].date;
        var ret = (eq[i] / eq[i - 1]) - 1.0;
        if (!byDate[d]) byDate[d] = {};
        byDate[d][r.pair] = ret;
      }
    });
    var dates = Object.keys(byDate).sort();
    var equity = [1.0];
    var rets = [];
    if (instCount > 0) {
      dates.forEach(function (d) {
        var dayMap = byDate[d];
        if (!dayMap) return;
        var sum = 0.0;
        ok.forEach(function (r) {
          if (Object.prototype.hasOwnProperty.call(dayMap, r.pair)) sum += dayMap[r.pair];
        });
        var avg = sum / instCount;
        equity.push(equity[equity.length - 1] * (1.0 + avg));
        rets.push(avg);
      });
    }
    var final = equity[equity.length - 1];
    var peak = 1.0, maxDd = 0.0;
    equity.forEach(function (e) {
      if (e > peak) peak = e;
      if (peak > 0) {
        var dd = (peak - e) / peak;
        if (dd > maxDd) maxDd = dd;
      }
    });
    var allTrades = [];
    ok.forEach(function (r) { r.trades.forEach(function (t) { allTrades.push(t); }); });
    var wins = 0, grossWin = 0.0, grossLoss = 0.0, sumR = 0.0;
    allTrades.forEach(function (t) {
      sumR += t.pnlR;
      if (t.pnlR > 0) { wins++; grossWin += t.pnlR; }
      else grossLoss += Math.abs(t.pnlR);
    });
    var years = 0.25, periodsPerYear = 252.0;
    if (dates.length > 1) {
      var t0 = Date.parse(dates[0] + "T00:00:00Z");
      var t1 = Date.parse(dates[dates.length - 1] + "T00:00:00Z");
      var spanYears = (t1 - t0) / 86400000 / 365.25;
      if (spanYears >= 0.25) {
        years = spanYears;
        periodsPerYear = dates.length / spanYears;
      }
    }
    var sharpe = 0.0;
    if (rets.length > 2) {
      var sd = stdDev(rets);
      if (sd > 0) {
        var mean = 0.0;
        for (var k = 0; k < rets.length; k++) mean += rets[k];
        mean = mean / rets.length;
        sharpe = (mean / sd) * Math.sqrt(periodsPerYear);
      }
    }
    var pf = 0.0;
    if (grossLoss > 0) pf = grossWin / grossLoss;
    else if (grossWin > 0) pf = Infinity;
    var cagr = final > 0 ? Math.pow(final, 1.0 / years) - 1.0 : 0.0;
    return {
      totalReturn: final - 1.0,
      cagr: cagr,
      maxDD: maxDd,
      sharpe: sharpe,
      profitFactor: pf,
      trades: allTrades.length,
      winRate: allTrades.length > 0 ? 100.0 * wins / allTrades.length : 0.0,
      expectancyR: allTrades.length > 0 ? sumR / allTrades.length : 0.0,
      equityCurve: equity
    };
  }

  function reasonList(ind, i, cfg, side) {
    var list = [];
    var c = ind.close[i], ef = ind.emaFast[i], es = ind.emaSlow[i], et = ind.emaTrend[i];
    var r = ind.rsi[i], a = ind.adx[i];
    var dir = "LONG";
    if (side === "SHORT") dir = "SHORT";
    else if (side === "" && ef < es) dir = "SHORT";
    var bull = dir === "LONG";
    var rsiLo = cfg.rsiLongMin, rsiHi = cfg.rsiLongMax;
    var rsiFilterOff = rsiLo <= 0 && rsiHi >= 100;
    var adxOff = cfg.adxMin <= 0;

    if (bull) {
      if (c > et) list.push("Price above 200-EMA: macro uptrend intact");
      else list.push("!Price below 200-EMA: macro trend is against longs");
      if (ef > es) list.push("20-EMA above 50-EMA: trend aligned");
      else list.push("!20-EMA below 50-EMA: no bullish alignment");
      if (c > ef) list.push("Price holding above 20-EMA");
      else list.push("!Price below 20-EMA: momentum broken");
      if (ef > ind.emaFast[i - 3]) list.push("20-EMA slope rising");
      else list.push("!20-EMA slope flat or falling");
      if (rsiFilterOff) list.push("~RSI " + fmt(r, 1) + ": momentum filter disabled in config");
      else if (r >= rsiLo && r <= rsiHi) list.push("RSI " + fmt(r, 1) + ": positive, not overbought");
      else list.push("!RSI " + fmt(r, 1) + ": outside " + cfg.rsiLongMin + "-" + cfg.rsiLongMax + " entry band");
    } else {
      if (c < et) list.push("Price below 200-EMA: macro downtrend intact");
      else list.push("!Price above 200-EMA: macro trend is against shorts");
      if (ef < es) list.push("20-EMA below 50-EMA: trend aligned");
      else list.push("!20-EMA above 50-EMA: no bearish alignment");
      if (c < ef) list.push("Price holding below 20-EMA");
      else list.push("!Price above 20-EMA: momentum broken");
      if (ef < ind.emaFast[i - 3]) list.push("20-EMA slope falling");
      else list.push("!20-EMA slope flat or rising");
      if (cfg.rsiShortMin <= 0 && cfg.rsiShortMax >= 100) list.push("~RSI " + fmt(r, 1) + ": momentum filter disabled in config");
      else if (r >= cfg.rsiShortMin && r <= cfg.rsiShortMax) list.push("RSI " + fmt(r, 1) + ": weak, not oversold");
      else list.push("!RSI " + fmt(r, 1) + ": outside " + cfg.rsiShortMin + "-" + cfg.rsiShortMax + " entry band");
    }
    if (adxOff) list.push("~ADX " + fmt(a, 1) + ": trend-strength filter disabled in config");
    else if (a >= cfg.adxMin) list.push("ADX " + fmt(a, 1) + ": trend has strength");
    else list.push("!ADX " + fmt(a, 1) + ": no trend, chop risk");

    var atrPct = 100.0 * ind.atr[i] / c;
    var pctile = percentileRank(ind.atr, ind.atr[i]);
    list.push("~Volatility: ATR " + fmt(atrPct, 2) + "% of price, " + fmt(pctile, 0) + "th percentile");
    return list;
  }

  function computeInstrument(pair, bars) {
    var inst = INSTRUMENTS[pair];
    if (!inst) throw new Error("Unknown instrument " + pair);
    if (!bars || bars.length < 60) throw new Error("Only " + (bars ? bars.length : 0) + " usable daily bars");
    var cfg = CONFIG.strategy;
    var ind = indicatorSet(bars, cfg);
    var costs = { spreadPips: inst.spreadPips, slippagePips: inst.slippagePips };
    var bt = backtest(bars, ind, cfg, costs, inst);
    var stats = tradeStats(bt.trades, bt.equity, bars);

    var n = bars.length;
    var i = n - 1;
    var last = bars[i];
    var prev = bars[i - 1];
    var changePct = 100.0 * ((last.close / prev.close) - 1.0);

    var action = "WAIT", side = "", entry = NaN, stop = NaN, target = NaN;
    if (bt.position !== null) {
      side = bt.position.side;
      entry = bt.position.entry;
      stop = bt.position.stop;
      target = bt.position.target;
      action = bt.pendingExit !== null ? "EXIT" : "HOLD";
    } else if (bt.pendingEntry !== null) {
      side = bt.pendingEntry.long ? "LONG" : "SHORT";
      action = bt.pendingEntry.long ? "BUY" : "SELL";
      entry = last.close;
      var atrSig = ind.atr[i];
      if (!isNaN(atrSig)) {
        if (side === "LONG") {
          stop = entry - cfg.stopAtr * atrSig;
          target = entry + cfg.targetAtr * atrSig;
        } else {
          stop = entry + cfg.stopAtr * atrSig;
          target = entry - cfg.targetAtr * atrSig;
        }
      }
    }

    var pip = inst.pip;
    var stopDist = NaN, stopPips = NaN, rr = NaN, lots = NaN, units = NaN, riskUsd = NaN;
    var atrPips = ind.atr[i] / pip;
    var atrPct = 100.0 * ind.atr[i] / last.close;
    var atrPctile = percentileRank(ind.atr, ind.atr[i]);

    if (!isNaN(entry) && !isNaN(stop)) {
      stopDist = Math.abs(entry - stop);
      stopPips = stopDist / pip;
      rr = Math.abs((target - entry) / (entry - stop));
      if (action !== "EXIT" && stopDist > 0) {
        riskUsd = CONFIG.account.size * CONFIG.account.riskPerTrade;
        units = riskUsd / stopDist;
        var notional = units * entry;
        var maxNotional = CONFIG.account.size * CONFIG.account.maxLeverage;
        if (notional > maxNotional && entry > 0) units = maxNotional / entry;
        lots = units / inst.contract;
      }
    }

    var reasons = reasonList(ind, i, cfg, side);
    var chartStart = Math.max(0, n - 120);
    var chart = {
      dates: bars.slice(chartStart).map(function (b) { return b.date; }),
      close: ind.close.slice(chartStart),
      emaFast: ind.emaFast.slice(chartStart),
      emaSlow: ind.emaSlow.slice(chartStart),
      emaTrend: ind.emaTrend.slice(chartStart)
    };

    var dp = priceDecimals(pip);
    var payload = {
      pair: pair,
      pretty: inst.pretty,
      name: inst.name,
      sourceShort: inst.sourceShort,
      kind: inst.kind,
      unit: inst.unit,
      unitDecimals: inst.unitDecimals,
      contract: inst.contract,
      pip: pip,
      priceDp: dp,
      note: inst.note,
      action: action,
      side: side,
      lastDate: last.date,
      lastClose: round(last.close, dp),
      changePct: round(changePct, 3),
      entry: round(entry, dp),
      stop: round(stop, dp),
      target: round(target, dp),
      rr: round(rr, 2),
      stopPips: round(stopPips, 1),
      lots: round(lots, 3),
      units: round(units, inst.unitDecimals),
      riskUsd: round(riskUsd, 2),
      atrPips: round(atrPips, 1),
      atrPct: round(atrPct, 3),
      atrPctile: round(atrPctile, 1),
      reasons: reasons,
      chart: chart,
      backtest: {
        trades: stats.trades,
        winRate: round(stats.winRate, 1),
        profitFactor: round(stats.profitFactor, 2),
        expectancyR: round(stats.expectancyR, 3),
        totalReturn: round(stats.totalReturn, 4),
        maxDD: round(stats.maxDD, 4),
        sharpe: round(stats.sharpe, 2)
      }
    };

    return { payload: payload, raw: { pair: pair, error: null, equity: bt.equity, bars: bars, trades: bt.trades } };
  }

  function computeAll(barsByPair) {
    var instruments = {};
    var rawResults = [];
    var asOf = "";
    ORDER.forEach(function (pair) {
      var inst = INSTRUMENTS[pair];
      try {
        var res = computeInstrument(pair, barsByPair[pair]);
        instruments[pair] = res.payload;
        rawResults.push(res.raw);
        if (res.payload.lastDate > asOf) asOf = res.payload.lastDate;
      } catch (err) {
        instruments[pair] = {
          pair: pair, pretty: inst.pretty, name: inst.name, sourceShort: inst.sourceShort,
          kind: inst.kind, note: inst.note, action: "ERR", error: String(err && err.message ? err.message : err),
          priceDp: priceDecimals(inst.pip)
        };
        rawResults.push({ pair: pair, error: "failed" });
      }
    });
    var rawPortfolio = portfolioStats(rawResults);
    var portfolio = {
      totalReturn: round(rawPortfolio.totalReturn, 4),
      maxDD: round(rawPortfolio.maxDD, 4),
      profitFactor: round(rawPortfolio.profitFactor, 2),
      trades: rawPortfolio.trades,
      winRate: round(rawPortfolio.winRate, 1),
      expectancyR: round(rawPortfolio.expectancyR, 3),
      sharpe: round(rawPortfolio.sharpe, 2)
    };
    return {
      generatedAt: new Date().toISOString(),
      history: CONFIG.history,
      account: CONFIG.account,
      order: ORDER.slice(),
      barsAsOf: asOf,
      instruments: instruments,
      portfolio: portfolio
    };
  }

  global.FxEngine = {
    CONFIG: CONFIG,
    INSTRUMENTS: INSTRUMENTS,
    ORDER: ORDER,
    priceDecimals: priceDecimals,
    computeAll: computeAll,
    computeInstrument: computeInstrument
  };
})(window);
