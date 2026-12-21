'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createBaseState } = require('../assets/js/data.js');
const barbell = require('../assets/js/barbell.js');

const FIXED_NOW = new Date('2026-01-15T14:30:00Z');

test('RF-1, RF-3, RF-12: computeMetrics calcula con precisión el estado base y aísla Cartera Preexistente', () => {
  const state = createBaseState();
  const m = barbell.computeMetrics(state);

  assert.equal(m.dapCapital, 2194300);
  assert.equal(m.dapGain, 55900);
  assert.equal(m.dapFinal, 2250200);
  assert.equal(m.dapExcess, 200);
  assert.equal(m.p2pClpTotal, 6010000);
  assert.ok(Math.abs(m.p2pUsdtTotal - 6010.0) < 1e-6);
  assert.equal(m.itauPostDap, 1795700);
  assert.equal(m.itauPreDap, 3990000);
  assert.ok(Math.abs(m.btcNetTotal - 0.04099432) < 1e-8);
  assert.equal(m.dcaCount, 2);
  assert.equal(m.dipCount, 0);
  assert.ok(Math.abs(m.usdtRemaining - 4010.0) < 1e-8);

  // Modificar Cartera Preexistente NO puede alterar ninguna métrica Barbell
  const altered = createBaseState();
  altered.preexisting[0].qty = 10.5;
  altered.preexisting[1].value = 999999;
  const m2 = barbell.computeMetrics(altered);
  assert.equal(m2.btcNetTotal, m.btcNetTotal);
  assert.equal(m2.avgBtcEffective, m.avgBtcEffective);
  assert.equal(m2.btcPnlUsdt, m.btcPnlUsdt);
  assert.equal(m2.totalBarbellUsd, m.totalBarbellUsd);
  assert.ok(m2.preTotalUsd > m.preTotalUsd);
});

test('RF-5, RF-6: detección y gestión de alertas para DAP 5 y DAP 6 renovables', () => {
  const s0 = createBaseState();
  const pending0 = barbell.getPendingRenewableDaps(s0);
  assert.deepEqual(
    pending0.map((d) => d.id),
    ['DAP 5', 'DAP 6']
  );

  const s1 = barbell.toggleDapRenewalDisabled(s0, 'DAP 5');
  assert.deepEqual(
    barbell.getPendingRenewableDaps(s1).map((d) => d.id),
    ['DAP 6']
  );

  const s2 = barbell.toggleDapRedeemed(s1, 'DAP 6');
  assert.equal(barbell.getPendingRenewableDaps(s2).length, 0);
  assert.equal(s2.daps.find((d) => d.id === 'DAP 6').status, 'Rescatado');
});

test('RF-7, RF-8: alta, edición y eliminación de fondeo P2P actualiza flujo bancario, plan y caja USDT', () => {
  const s0 = createBaseState();
  const added = barbell.addP2PRecord(
    s0,
    { label: 'Tramo Final', clp: 1795700, usdt: 1795.7, detail: 'Cierre P2P' },
    FIXED_NOW
  );
  assert.equal(added.ok, true);
  assert.equal(added.state.p2pRecords.length, 4);
  assert.equal(added.state.p2pPlanned[0].clp, 0);
  assert.ok(
    Math.abs(added.state.usdtEarnAvailableExact - (s0.usdtEarnAvailableExact + 1795.7)) < 1e-6
  );

  const newRec = added.state.p2pRecords[3];
  const edited = barbell.updateP2PRecord(added.state, newRec.id, {
    label: 'Tramo Final Ajustado',
    clp: 1500000,
    usdt: 1500.0,
    detail: 'Ajustado',
  });
  assert.equal(edited.ok, true);
  assert.equal(edited.state.p2pRecords[3].label, 'Tramo Final Ajustado');
  assert.ok(
    Math.abs(edited.state.usdtEarnAvailableExact - (s0.usdtEarnAvailableExact + 1500.0)) < 1e-6
  );

  const deleted = barbell.deleteP2PRecord(edited.state, newRec.id);
  assert.equal(deleted.ok, true);
  assert.equal(deleted.state.p2pRecords.length, 3);
  assert.ok(
    Math.abs(deleted.state.usdtEarnAvailableExact - s0.usdtEarnAvailableExact) < 1e-6
  );

  const bad = barbell.addP2PRecord(s0, { label: '', clp: -10, usdt: 0 }, FIXED_NOW);
  assert.equal(bad.ok, false);
});

test('RF-9, RF-10: compras BTC separan DCA (Earn) y Reserva en Caída (Spot bloqueado) sin desincronizar calendario', () => {
  const s0 = createBaseState();

  const dipRes = barbell.addBtcPurchase(
    s0,
    {
      label: 'Orden -5%',
      kind: 'dip',
      dipId: 'dip-5',
      usdt: 700.0,
      priceExec: 45600.0,
      btcNet: 0.015335,
      feeBtc: 0.000015,
    },
    FIXED_NOW
  );
  assert.equal(dipRes.ok, true);
  assert.equal(dipRes.state.btcPurchases.length, 3);
  assert.ok(
    Math.abs(dipRes.state.usdtSpotLockedExact - (s0.usdtSpotLockedExact - 700.0)) < 1e-5
  );
  assert.equal(dipRes.state.usdtEarnAvailableExact, s0.usdtEarnAvailableExact);
  assert.equal(
    dipRes.state.dipReserves.find((r) => r.id === 'dip-5').status,
    'Ejecutada'
  );
  assert.equal(barbell.getDcaPurchases(dipRes.state).length, 2);

  const dcaRes = barbell.addBtcPurchase(
    dipRes.state,
    {
      label: 'Tramo 3 DCA',
      kind: 'dca',
      usdt: 1000.0,
      priceExec: 49000.0,
      btcNet: 0.02038,
      feeBtc: 0.00002,
    },
    FIXED_NOW
  );
  assert.equal(dcaRes.ok, true);
  assert.equal(barbell.getDcaPurchases(dcaRes.state).length, 3);
  assert.ok(
    Math.abs(dcaRes.state.usdtEarnAvailableExact - (s0.usdtEarnAvailableExact - 1000.0)) < 1e-5
  );

  const dipId = dipRes.state.btcPurchases[2].id;
  const delRes = barbell.deleteBtcPurchase(dcaRes.state, dipId);
  assert.equal(delRes.ok, true);
  assert.ok(Math.abs(delRes.state.usdtSpotLockedExact - s0.usdtSpotLockedExact) < 1e-5);
  assert.equal(
    delRes.state.dipReserves.find((r) => r.id === 'dip-5').status,
    'Abierta (0%)'
  );
});

test('RF-11: computeTakeProfitLadder genera 5 hitos × 20% desde precio promedio efectivo neto', () => {
  const ladder = barbell.computeTakeProfitLadder(45000, 0.2);
  assert.equal(ladder.length, 5);
  assert.equal(ladder[0].pct, 20);
  assert.equal(ladder[0].targetPrice, 54000);
  assert.ok(Math.abs(ladder[0].btcToSell - 0.04) < 1e-10);
  assert.ok(Math.abs(ladder[0].usdtReturn - 2160) < 1e-6);
  assert.equal(ladder[4].pct, 100);
  assert.equal(ladder[4].targetPrice, 90000);
});

test('RF-19: buildOperationsCsv genera CSV válido y neutraliza inyección de fórmulas (=, +, -, @)', () => {
  const state = createBaseState();
  state.p2pRecords[0].label = '=CMD|" /C calc"!A0';
  state.btcPurchases[0].label = '+SUM(A1:A2), "quote"';
  const csv = barbell.buildOperationsCsv(state);
  assert.match(csv, /^Tipo,Etiqueta,Fecha,/);
  assert.ok(csv.includes("'=CMD"));
  assert.ok(csv.includes("'+SUM(A1:A2)"));
});
