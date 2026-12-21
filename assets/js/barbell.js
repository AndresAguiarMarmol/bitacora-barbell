/**
 * Lógica Financiera Pura — Bitácora Estrategia Barbell (Itaú & Binance)
 * Todas las funciones son puras, inmutables y deterministas (fecha `hoy` inyectada).
 * Exportación dual: navegador (window.BARBELL_LOGIC) y Node.js (module.exports).
 */
(function (root, factory) {
  const secMod =
    typeof module === 'object' && module.exports
      ? require('./security.js')
      : root.BARBELL_SECURITY;
  const exported = factory(secMod);
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.BARBELL_LOGIC = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (SEC) {
  'use strict';

  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  function sanitize(value, maxLen = 120) {
    return SEC ? SEC.sanitizeText(value, maxLen) : String(value ?? '').trim().slice(0, maxLen);
  }

  function formatDateEsCl(date = new Date(), withTime = false) {
    const d = date instanceof Date ? date : new Date(date);
    const pad = (n) => String(n).padStart(2, '0');
    const day = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    if (!withTime) return day;
    return `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function generateId(prefix, hoy = new Date()) {
    const ts = (hoy instanceof Date ? hoy : new Date(hoy)).getTime().toString(36);
    const rnd = Math.random().toString(36).slice(2, 6);
    return `${prefix}-${ts}-${rnd}`;
  }

  function formatClp(n) {
    const num = Number.isFinite(Number(n)) ? Number(n) : 0;
    const sign = num < 0 ? '-' : '';
    return `${sign}$${Math.round(Math.abs(num)).toLocaleString('es-CL')}`;
  }

  function formatUsd(n, decimals = 2) {
    const num = Number.isFinite(Number(n)) ? Number(n) : 0;
    const sign = num < 0 ? '-' : '';
    return `${sign}$${Math.abs(num).toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })}`;
  }

  function getDcaPurchases(state) {
    return (state.btcPurchases || []).filter((b) => b.kind !== 'dip');
  }

  function getDipPurchases(state) {
    return (state.btcPurchases || []).filter((b) => b.kind === 'dip');
  }

  function getPendingRenewableDaps(state) {
    return (state.daps || []).filter(
      (d) => d.type === 'Renovable' && !d.renewalDisabled && d.status !== 'Rescatado'
    );
  }

  function computeMetrics(state) {
    const dapCapital = state.daps.reduce((s, d) => s + d.capital, 0);
    const dapGain = state.daps.reduce((s, d) => s + d.gain, 0);
    const dapFinal = state.daps.reduce((s, d) => s + d.final, 0);
    const dapExcess = state.daps.reduce((s, d) => s + d.excess, 0);
    const dapSharePct = state.loanLiquidClp > 0 ? (dapCapital / state.loanLiquidClp) * 100 : 0;

    const p2pClpTotal = state.p2pRecords.reduce((s, r) => s + r.clp, 0);
    const p2pUsdtTotal = state.p2pRecords.reduce((s, r) => s + r.usdt, 0);
    const avgRateClpUsdt = p2pUsdtTotal > 0 ? p2pClpTotal / p2pUsdtTotal : 1064.62;

    const itauPostDap =
      state.loanLiquidClp - dapCapital - p2pClpTotal - state.personalAdjustmentClp;
    const itauPreDap =
      state.loanLiquidClp - p2pClpTotal - state.personalAdjustmentClp;

    const btcUsdtSpent = state.btcPurchases.reduce((s, b) => s + b.usdt, 0);
    const btcNetTotal = state.btcPurchases.reduce((s, b) => s + b.btcNet, 0);
    const btcFeeTotal = state.btcPurchases.reduce((s, b) => s + (b.feeBtc || 0), 0);
    const avgBtcEffective = btcNetTotal > 0 ? btcUsdtSpent / btcNetTotal : 45077.8;

    const dcaCount = getDcaPurchases(state).length;
    const dipCount = getDipPurchases(state).length;

    const usdtSpotLocked = Math.max(0, state.usdtSpotLockedExact || 0);
    const usdtEarnAvailable = Math.max(0, state.usdtEarnAvailableExact || 0);
    const usdtRemaining = usdtSpotLocked + usdtEarnAvailable;
    const usdtPriceRef = state.usdtPriceRef || 0.99951;

    const btcValueUsdt = btcNetTotal * state.liveBtcPrice;
    const btcPnlUsdt = btcValueUsdt - btcUsdtSpent;
    const btcPnlPct = btcUsdtSpent > 0 ? (btcPnlUsdt / btcUsdtSpent) * 100 : 0;
    const totalBarbellUsd = btcValueUsdt + usdtRemaining * usdtPriceRef;

    // Aislamiento estricto: Cartera Preexistente se calcula completamente aparte
    const preTotalUsd = state.preexisting.reduce((s, a) => {
      if (a.asset === 'BTC') return s + a.qty * state.liveBtcPrice;
      return s + a.value;
    }, 0);

    return {
      dapCapital,
      dapGain,
      dapFinal,
      dapExcess,
      dapSharePct,
      p2pClpTotal,
      p2pUsdtTotal,
      avgRateClpUsdt,
      itauPostDap,
      itauPreDap,
      btcUsdtSpent,
      btcNetTotal,
      btcFeeTotal,
      avgBtcEffective,
      dcaCount,
      dipCount,
      usdtSpotLocked,
      usdtEarnAvailable,
      usdtRemaining,
      btcValueUsdt,
      btcPnlUsdt,
      btcPnlPct,
      totalBarbellUsd,
      preTotalUsd,
    };
  }

  function computeTakeProfitLadder(
    avgBtcEffective,
    btcNetTotal,
    percentages = [20, 40, 60, 80, 100]
  ) {
    const sellRatio = 1 / percentages.length;
    return percentages.map((pct, idx) => {
      const targetPrice = avgBtcEffective * (1 + pct / 100);
      const btcToSell = btcNetTotal * sellRatio;
      const usdtReturn = btcToSell * targetPrice;
      return {
        index: idx + 1,
        label: `Hito ${idx + 1}`,
        pct,
        sellPct: Math.round(sellRatio * 100),
        targetPrice,
        btcToSell,
        usdtReturn,
      };
    });
  }

  function toggleDapRenewalDisabled(state, dapId) {
    const next = cloneState(state);
    const dap = next.daps.find((d) => d.id === dapId);
    if (dap && dap.type === 'Renovable') {
      dap.renewalDisabled = !dap.renewalDisabled;
    }
    return next;
  }

  function toggleDapRedeemed(state, dapId) {
    const next = cloneState(state);
    const dap = next.daps.find((d) => d.id === dapId);
    if (dap) {
      dap.status = dap.status === 'Rescatado' ? 'Vigente' : 'Rescatado';
    }
    return next;
  }

  function addP2PRecord(state, input, hoy = new Date()) {
    const label = sanitize(input && input.label, 80);
    const detail = sanitize((input && input.detail) || 'Registro manual', 160);
    const clp = Number(input && input.clp);
    const usdt = Number(input && input.usdt);

    if (!label || !Number.isFinite(clp) || !Number.isFinite(usdt) || clp <= 0 || usdt <= 0) {
      return { ok: false, state, error: 'Ingresa etiqueta, monto CLP > 0 y USDT > 0.' };
    }

    const prevMetrics = computeMetrics(state);
    const warning =
      clp > prevMetrics.itauPostDap
        ? `Atención: el monto (${formatClp(clp)}) supera el saldo Itaú disponible (${formatClp(prevMetrics.itauPostDap)}).`
        : null;

    const next = cloneState(state);
    next.p2pRecords.push({
      id: generateId('p2p', hoy),
      label,
      date: formatDateEsCl(hoy, true),
      detail,
      clp,
      usdt,
      status: 'Ejecutada',
    });
    next.usdtEarnAvailableExact = Math.max(0, (next.usdtEarnAvailableExact || 0) + usdt);
    if (next.p2pPlanned.length > 0) {
      next.p2pPlanned[0].clp = Math.max(0, next.p2pPlanned[0].clp - clp);
    }

    return { ok: true, state: next, warning };
  }

  function updateP2PRecord(state, id, patch) {
    const next = cloneState(state);
    const rec = next.p2pRecords.find((r) => r.id === id);
    if (!rec) {
      return { ok: false, state, error: 'Registro P2P no encontrado.' };
    }

    const label = sanitize(patch.label !== undefined ? patch.label : rec.label, 80);
    const detail = sanitize(patch.detail !== undefined ? patch.detail : rec.detail, 160);
    const clp = patch.clp !== undefined ? Number(patch.clp) : rec.clp;
    const usdt = patch.usdt !== undefined ? Number(patch.usdt) : rec.usdt;

    if (!label || !Number.isFinite(clp) || !Number.isFinite(usdt) || clp <= 0 || usdt <= 0) {
      return { ok: false, state, error: 'Valores inválidos al editar P2P.' };
    }

    const deltaClp = clp - rec.clp;
    const deltaUsdt = usdt - rec.usdt;

    rec.label = label;
    rec.detail = detail;
    rec.clp = clp;
    rec.usdt = usdt;

    next.usdtEarnAvailableExact = Math.max(0, (next.usdtEarnAvailableExact || 0) + deltaUsdt);
    if (next.p2pPlanned.length > 0) {
      next.p2pPlanned[0].clp = Math.max(0, next.p2pPlanned[0].clp - deltaClp);
    }

    return { ok: true, state: next };
  }

  function deleteP2PRecord(state, id) {
    const next = cloneState(state);
    const idx = next.p2pRecords.findIndex((r) => r.id === id);
    if (idx === -1) {
      return { ok: false, state, error: 'Registro P2P no encontrado.' };
    }
    const [removed] = next.p2pRecords.splice(idx, 1);
    next.usdtEarnAvailableExact = Math.max(0, (next.usdtEarnAvailableExact || 0) - removed.usdt);
    if (next.p2pPlanned.length > 0) {
      next.p2pPlanned[0].clp = Math.max(0, next.p2pPlanned[0].clp + removed.clp);
    }
    return { ok: true, state: next, removed };
  }

  function addBtcPurchase(state, input, hoy = new Date()) {
    const label = sanitize(input && input.label, 80);
    const kind = input && input.kind === 'dip' ? 'dip' : 'dca';
    const dipId = kind === 'dip' && input && input.dipId ? sanitize(input.dipId, 40) : null;
    const usdt = Number(input && input.usdt);
    const priceExec = Number(input && input.priceExec);
    const btcNet = Number(input && input.btcNet);
    const feeBtc =
      input && input.feeBtc !== undefined && input.feeBtc !== ''
        ? Number(input.feeBtc)
        : 0;

    if (
      !label ||
      !Number.isFinite(usdt) ||
      !Number.isFinite(priceExec) ||
      !Number.isFinite(btcNet) ||
      !Number.isFinite(feeBtc) ||
      usdt <= 0 ||
      priceExec <= 0 ||
      btcNet <= 0 ||
      feeBtc < 0
    ) {
      return {
        ok: false,
        state,
        error: 'Completa etiqueta, USDT > 0, precio > 0, BTC neto > 0 y comisión >= 0.',
      };
    }

    const next = cloneState(state);
    let warning = null;

    if (kind === 'dip') {
      if (usdt > next.usdtSpotLockedExact) {
        warning = `Atención: los ${usdt.toFixed(2)} USDT superan el saldo Spot bloqueado (${next.usdtSpotLockedExact.toFixed(2)} USDT).`;
      }
      next.usdtSpotLockedExact = Math.max(0, (next.usdtSpotLockedExact || 0) - usdt);
      if (dipId) {
        const dip = next.dipReserves.find((r) => r.id === dipId);
        if (dip) dip.status = 'Ejecutada';
      }
    } else {
      if (usdt > next.usdtEarnAvailableExact) {
        warning = `Atención: los ${usdt.toFixed(2)} USDT superan el saldo Earn disponible (${next.usdtEarnAvailableExact.toFixed(2)} USDT).`;
      }
      next.usdtEarnAvailableExact = Math.max(0, (next.usdtEarnAvailableExact || 0) - usdt);
    }

    next.btcPurchases.push({
      id: generateId('btc', hoy),
      label,
      date: formatDateEsCl(hoy, true),
      kind,
      dipId,
      usdt,
      priceExec,
      btcGross: btcNet + feeBtc,
      feeBtc,
      btcNet,
      status: 'Ejecutada',
    });

    return { ok: true, state: next, warning };
  }

  function deleteBtcPurchase(state, id) {
    const next = cloneState(state);
    const idx = next.btcPurchases.findIndex((b) => b.id === id);
    if (idx === -1) {
      return { ok: false, state, error: 'Compra BTC no encontrada.' };
    }
    const [removed] = next.btcPurchases.splice(idx, 1);

    if (removed.kind === 'dip') {
      next.usdtSpotLockedExact = Math.max(0, (next.usdtSpotLockedExact || 0) + removed.usdt);
      if (removed.dipId) {
        const stillLinked = next.btcPurchases.some((b) => b.dipId === removed.dipId);
        if (!stillLinked) {
          const dip = next.dipReserves.find((r) => r.id === removed.dipId);
          if (dip) dip.status = 'Abierta (0%)';
        }
      }
    } else {
      next.usdtEarnAvailableExact = Math.max(0, (next.usdtEarnAvailableExact || 0) + removed.usdt);
    }

    return { ok: true, state: next, removed };
  }

  function escapeCsvCell(value) {
    let str = value === null || value === undefined ? '' : String(value);
    // Protección anti-CSV Formula Injection (Excel/LibreOffice)
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function buildOperationsCsv(state) {
    const headers = [
      'Tipo',
      'Etiqueta',
      'Fecha',
      'Detalle',
      'CLP',
      'USDT',
      'Precio_Ejecucion_USDT',
      'BTC_Neto',
      'Comision_BTC',
      'Estado',
    ];
    const rows = [headers.map(escapeCsvCell).join(',')];

    for (const d of state.daps) {
      rows.push(
        [
          'DAP',
          d.id,
          `${d.start} -> ${d.end}`,
          `${d.type}${d.doc ? ' | ' + d.doc : ''}`,
          d.capital,
          '',
          '',
          '',
          '',
          d.status,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    for (const r of state.p2pRecords) {
      rows.push(
        ['P2P', r.label, r.date, r.detail || '', r.clp, r.usdt, (r.clp / r.usdt).toFixed(2), '', '', r.status]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    for (const b of state.btcPurchases) {
      rows.push(
        [
          b.kind === 'dip' ? 'BTC_CAIDA' : 'BTC_DCA',
          b.label,
          b.date,
          b.dipId || '',
          '',
          b.usdt.toFixed(4),
          b.priceExec.toFixed(2),
          b.btcNet.toFixed(8),
          (b.feeBtc || 0).toFixed(8),
          b.status,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    return rows.join('\r\n');
  }

  return {
    cloneState,
    formatDateEsCl,
    formatClp,
    formatUsd,
    getDcaPurchases,
    getDipPurchases,
    getPendingRenewableDaps,
    computeMetrics,
    computeTakeProfitLadder,
    toggleDapRenewalDisabled,
    toggleDapRedeemed,
    addP2PRecord,
    updateP2PRecord,
    deleteP2PRecord,
    addBtcPurchase,
    deleteBtcPurchase,
    escapeCsvCell,
    buildOperationsCsv,
  };
});
