/**
 * Fuente única de la verdad — Bitácora Estrategia Barbell (Plantilla Demo sin PII)
 * Los datos financieros personales reales jamás se almacenan en el repositorio público:
 * se cargan localmente mediante "Importar JSON" y se protegen con la Bóveda AES-GCM.
 * Exportación dual: navegador (window.BARBELL_DATA) y Node.js (module.exports).
 */
(function (root, factory) {
  const exported = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.BARBELL_DATA = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'bitacora_barbell_v5_20122026';
  const THEME_STORAGE_KEY = 'theme';
  const PRIVACY_STORAGE_KEY = 'barbell_privacy_mode';
  const AUTOLOCK_STORAGE_KEY = 'barbell_autolock_minutes';
  const CLOUD_META_STORAGE_KEY = 'barbell_cloud_meta';
  const SCHEMA_VERSION = 2;
  const BASE_SNAPSHOT_LABEL = 'Plantilla Demo (importa tu JSON personal)';
  const ITAU_ACCOUNT_REF = 'Cuenta Corriente';
  const BINANCE_TICKER_URL = 'https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT';

  const BARBELL_BASE_STATE = Object.freeze({
    schemaVersion: SCHEMA_VERSION,
    liveBtcPrice: 50000.0,
    usdtPriceRef: 1.0,
    loanLiquidClp: 10000000,
    monthlyInstallment: 250000,
    personalAdjustmentClp: 0,
    daps: [
      { id: 'DAP 1', doc: '', start: '01/01/2026', end: '01/04/2026', capital: 247500, gain: 2600, final: 250100, excess: 100, rate: '0,3500%', type: 'Fijo', status: 'Vigente', renewalDisabled: true },
      { id: 'DAP 2', doc: '', start: '01/01/2026', end: '01/05/2026', capital: 246500, gain: 3500, final: 250000, excess: 0, rate: '0,3600%', type: 'Fijo', status: 'Vigente', renewalDisabled: true },
      { id: 'DAP 3', doc: '', start: '01/01/2026', end: '01/06/2026', capital: 245600, gain: 4400, final: 250000, excess: 0, rate: '0,3600%', type: 'Fijo', status: 'Vigente', renewalDisabled: true },
      { id: 'DAP 4', doc: '', start: '01/01/2026', end: '01/07/2026', capital: 244700, gain: 5300, final: 250000, excess: 0, rate: '0,3650%', type: 'Fijo', status: 'Vigente', renewalDisabled: true },
      { id: 'DAP 5', doc: 'demo-doc-005', start: '01/01/2026', end: '01/08/2026', capital: 243800, gain: 6200, final: 250000, excess: 0, rate: '0,3650%', type: 'Renovable', status: 'Vigente', renewalDisabled: false },
      { id: 'DAP 6', doc: 'demo-doc-006', start: '01/01/2026', end: '01/09/2026', capital: 242900, gain: 7100, final: 250000, excess: 0, rate: '0,3700%', type: 'Renovable', status: 'Vigente', renewalDisabled: false },
      { id: 'DAP 7', doc: '', start: '01/01/2026', end: '01/10/2026', capital: 242000, gain: 8000, final: 250000, excess: 0, rate: '0,3700%', type: 'Fijo', status: 'Vigente', renewalDisabled: true },
      { id: 'DAP 8', doc: '', start: '01/01/2026', end: '01/11/2026', capital: 241100, gain: 9000, final: 250100, excess: 100, rate: '0,3750%', type: 'Fijo', status: 'Vigente', renewalDisabled: true },
      { id: 'DAP 9', doc: '', start: '01/01/2026', end: '01/12/2026', capital: 240200, gain: 9800, final: 250000, excess: 0, rate: '0,3750%', type: 'Fijo', status: 'Vigente', renewalDisabled: true },
    ],
    p2pRecords: [
      { id: 'p2p-1', label: 'Prueba P2P', date: '01/01/2026', detail: 'Validación inicial de contacto', clp: 10000, usdt: 10.0, status: 'Ejecutada' },
      { id: 'p2p-2', label: 'Tramo 1', date: '02/01/2026 10:00', detail: 'Contraparte Demo • Orden DEMO-001', clp: 3000000, usdt: 3000.0, status: 'Ejecutada' },
      { id: 'p2p-3', label: 'Tramo 2', date: '03/01/2026 11:30', detail: 'Contraparte Demo • Orden DEMO-002', clp: 3000000, usdt: 3000.0, status: 'Ejecutada' },
    ],
    p2pPlanned: [
      { id: 'plan-1', label: 'Tramo final (Saldo)', date: 'Pendiente', detail: 'Saldo restante planificado para fondeo', clp: 1795700 },
    ],
    btcPurchases: [
      {
        id: 'btc-1',
        label: 'Tramo 1 DCA',
        date: '02/01/2026 12:00',
        kind: 'dca',
        dipId: null,
        usdt: 1000.0,
        priceExec: 48000.0,
        btcGross: 0.02083333,
        feeBtc: 0.00002083,
        btcNet: 0.0208125,
        status: 'Ejecutada',
      },
      {
        id: 'btc-2',
        label: 'Tramo 2 DCA',
        date: '05/01/2026 12:00',
        kind: 'dca',
        dipId: null,
        usdt: 1000.0,
        priceExec: 49500.0,
        btcGross: 0.02020202,
        feeBtc: 0.0000202,
        btcNet: 0.02018182,
        status: 'Ejecutada',
      },
    ],
    usdtSpotLockedExact: 2100.0,
    usdtEarnAvailableExact: 1910.0,
    dcaSchedule: [
      { id: 'dca-1', label: 'Tramo 1 DCA (14%)', date: '02/01/2026', estUsdt: 1000.0 },
      { id: 'dca-2', label: 'Tramo 2 DCA (14%)', date: '05/01/2026', estUsdt: 1000.0 },
      { id: 'dca-3', label: 'Tramo 3 DCA (14%)', date: '08/01/2026', estUsdt: 1000.0 },
      { id: 'dca-4', label: 'Tramo 4 DCA (14%)', date: '11/01/2026', estUsdt: 1000.0 },
      { id: 'dca-5', label: 'Tramo 5 DCA (14%)', date: '14/01/2026', estUsdt: 1000.0 },
    ],
    dipReserves: [
      { id: 'dip-5', level: '-5 %', date: '02/01 12:15', pct: '10%', price: 45600.0, btcGross: 0.01535, estUsdt: 700.0, status: 'Abierta (0%)' },
      { id: 'dip-10', level: '-10 %', date: '02/01 12:20', pct: '10%', price: 43200.0, btcGross: 0.0162, estUsdt: 700.0, status: 'Abierta (0%)' },
      { id: 'dip-15', level: '-15 %', date: '02/01 12:25', pct: '10%', price: 40800.0, btcGross: 0.01715, estUsdt: 700.0, status: 'Abierta (0%)' },
    ],
    preexisting: [
      { asset: 'BTC', location: 'Earn Flexible (Demo)', qty: 0.1, refPrice: 50000.0, cost: null, value: 5000.0, pnl: null },
      { asset: 'SOL', location: 'Exchange (Demo)', qty: 10.0, refPrice: 100.0, cost: 120.0, value: 1000.0, pnl: -200.0 },
      { asset: 'XRP', location: 'Exchange (Demo)', qty: 500.0, refPrice: 0.8, cost: 1.0, value: 400.0, pnl: -100.0 },
    ],
  });

  function createBaseState() {
    return JSON.parse(JSON.stringify(BARBELL_BASE_STATE));
  }

  return {
    STORAGE_KEY,
    THEME_STORAGE_KEY,
    PRIVACY_STORAGE_KEY,
    AUTOLOCK_STORAGE_KEY,
    CLOUD_META_STORAGE_KEY,
    SCHEMA_VERSION,
    BASE_SNAPSHOT_LABEL,
    ITAU_ACCOUNT_REF,
    BINANCE_TICKER_URL,
    BARBELL_BASE_STATE,
    createBaseState,
  };
});
