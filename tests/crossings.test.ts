import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildNetwork, distance, matchPoints, type Network, type Position, type Road } from '../src';

interface Case {
  roads: Road[];
  points: Position[];
}

const data: { dividedJunction: Case; bridgeRamp: Case } = JSON.parse(readFileSync(resolve(__dirname, 'data/samarinda-junctions.json'), 'utf8'));

const degrees = (net: Network): number[] => Array.from({ length: net.nodeCount }, (_, n) => net.arcStart[n + 1] - net.arcStart[n]);

const match = (c: Case, crossings: boolean) =>
  matchPoints(
    c.points.map(([lng, lat]) => ({ lng, lat })),
    buildNetwork(c.roads, { crossings }),
  );

describe('crossing lines', () => {
  const horizontal: Road = { coordinates: [[106.8, -6.2], [106.81, -6.2]] };
  const vertical: Road = { coordinates: [[106.805, -6.205], [106.805, -6.195]] };

  it('leaves lines that cross without a shared vertex apart by default', () => {
    const net = buildNetwork([horizontal, vertical]);
    expect(net.nodeCount).toBe(4);
    expect(net.edgeCount).toBe(2);
  });

  it('joins at-grade lines where they cross when asked to', () => {
    const net = buildNetwork([horizontal, vertical], { crossings: true });
    expect(net.nodeCount).toBe(5);
    expect(net.edgeCount).toBe(4);
    expect(degrees(net).filter((d) => d === 4)).toHaveLength(1);
  });

  it('keeps bridges and tunnels apart from the roads they cross', () => {
    for (const level of [1, -1]) {
      const net = buildNetwork([horizontal, { ...vertical, level }], { crossings: true });
      expect(net.edgeCount).toBe(2);
    }
    expect(buildNetwork([{ ...horizontal, level: 1 }, { ...vertical, level: 1 }], { crossings: true }).edgeCount).toBe(2);
  });

  it('joins a vertex that sits on another line just past where it crosses', () => {
    const bent: Road = { coordinates: [[106.805, -6.205], [106.805001, -6.199996], [106.806, -6.195]] };
    const net = buildNetwork([horizontal, bent], { crossings: true });
    expect(net.nodeCount).toBe(5);
    expect(net.edgeCount).toBe(4);
  });
});

describe('junctions dropped by tile simplification', () => {
  it('stays on the left-hand carriageway and turns where the tiles lost the shared vertex', () => {
    const c = data.dividedJunction;
    const eastbound = c.points.map(([lng], i) => (lng < 117.1507 ? i : -1)).filter((i) => i >= 0);
    const northOf = (result: ReturnType<typeof match>, i: number) => result[i].position.lat > c.points[i][1];
    const before = match(c, false);
    expect(eastbound.some((i) => !northOf(before, i))).toBe(true);
    const after = match(c, true);
    for (const i of eastbound) {
      expect(after[i].matched).toBe(true);
      expect(northOf(after, i)).toBe(true);
    }
    const last = c.points.length - 1;
    expect(distance(c.points[last][0], c.points[last][1], after[last].position.lng, after[last].position.lat)).toBeLessThan(8);
  });

  it('turns onto a bridge without looping around the ramps', () => {
    const c = data.bridgeRamp;
    const drawn = (result: ReturnType<typeof match>) => {
      const ratios: number[] = [];
      let prev = -1;
      result.forEach((q, i) => {
        if (q.skipped || !q.matched) return;
        if (prev >= 0) {
          const line = [result[prev].position, ...q.path, q.position];
          let length = 0;
          for (let k = 1; k < line.length; k += 1) length += distance(line[k - 1].lng, line[k - 1].lat, line[k].lng, line[k].lat);
          const raw = distance(c.points[prev][0], c.points[prev][1], c.points[i][0], c.points[i][1]);
          ratios.push(length - raw * 1.3);
        }
        prev = i;
      });
      return ratios;
    };
    expect(Math.max(...drawn(match(c, false)))).toBeGreaterThan(15);
    expect(Math.max(...drawn(match(c, true)))).toBeLessThanOrEqual(15);
  });
});
