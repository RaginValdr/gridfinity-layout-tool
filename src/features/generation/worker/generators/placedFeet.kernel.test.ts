// @vitest-environment node
/**
 * The feet that `placedBinExport` picks for a bin have to hold the real print,
 * so this drops the generated bin into a generated baseplate where the layout
 * puts it, and then pushes it to each side. A bin that is held drops all the
 * way at its own place, and lands on a ridge once it is pushed.
 *
 * Runs over designs whose insides reach the floor above the feet: a pocket cut
 * down to it crosses the seam between two half feet that were one full foot.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import type { Bin, OverhangConfig } from '@/core/types';
import { designId, gridUnits, mm } from '@/core/types';
import type { MeshData } from '@/features/generation/bridge/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, ResolvedBaseplateParams } from '@/shared/types/bin';
import { placedBinExport } from '@/shared/utils/placedBinExport';
import type { PlacedBinExport, PlacementLayout } from '@/shared/utils/placedBinExport';
import { createTestBin } from '@/test/testUtils';
import { initTestKernel } from '@/test/initTestKernel';
import { seatDepth } from './__kernel-tests__/binSeating';
import { analyze } from './__kernel-tests__/exportIntegrityRunner';
import { makeCutout } from './__kernel-tests__/scenarioTypes';
import type * as BinExporterModule from './binExporter';

const PITCH = 42;
const PLATE = 4;
/** Within half a probe step of the pocket floor. */
const SEATED_MM = 4;
/** Past the 0.25 mm of clearance on each side, with room for the 1 mm probe grid. */
const PUSH_MM = 1.5;

const LAYOUT: PlacementLayout = {
  drawer: { width: gridUnits(PLATE), depth: gridUnits(PLATE) },
  gridUnitMm: mm(PITCH),
  heightUnitMm: mm(7),
};

let generateBin: (params: BinParams) => MeshData;
let exportBin: typeof BinExporterModule.exportBin;
let plate: MeshData;

beforeAll(async () => {
  await initTestKernel();
  generateBin = (await import('./binOrchestrator')).generateBin;
  exportBin = (await import('./binExporter')).exportBin;
  const { generateBaseplate } = await import('./baseplateGenerator');
  const params: ResolvedBaseplateParams = {
    width: PLATE,
    depth: PLATE,
    gridUnitMm: PITCH,
    magnetHoles: false,
    magnetDiameter: 6.5,
    magnetDepth: 2.4,
    paddingLeft: 0,
    paddingRight: 0,
    paddingFront: 0,
    paddingBack: 0,
    fractionalEdgeX: 'end',
    fractionalEdgeY: 'end',
    lightweight: false,
  };
  plate = generateBaseplate(params, () => {}, false);
}, 120_000);

const NONE = { left: 0, right: 0, front: 0, back: 0 };

interface Place {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly overhang?: Partial<OverhangConfig>;
}

function place(design: BinParams, at: Place): PlacedBinExport {
  const bin: Bin = createTestBin({
    linkedDesignId: designId('d1'),
    x: gridUnits(at.x),
    y: gridUnits(at.y),
    width: gridUnits(at.width),
    depth: gridUnits(at.depth),
    overhang: { ...NONE, enabled: true, feet: false, sizedInMm: true, ...at.overhang },
  });
  return placedBinExport(bin, { ...design, width: at.width, depth: at.depth }, LAYOUT);
}

/** How deep the bin drops where it stands, pushed by `dx` and `dy`. */
function dropAt(bin: MeshData, at: Place, dx = 0, dy = 0): number {
  const middle = PLATE / 2;
  const place = {
    dx: (at.x + at.width / 2 - middle) * PITCH + dx,
    dy: (at.y + at.depth / 2 - middle) * PITCH + dy,
  };
  return seatDepth(bin, plate, place, 1).mm;
}

function expectHeld(params: BinParams, at: Place): void {
  const mesh = generateBin(params);
  expect(dropAt(mesh, at), 'drops in').toBeGreaterThanOrEqual(SEATED_MM);
  expect(dropAt(mesh, at, -PUSH_MM), 'pushed left').toBeLessThan(SEATED_MM);
  expect(dropAt(mesh, at, PUSH_MM), 'pushed right').toBeLessThan(SEATED_MM);
  expect(dropAt(mesh, at, 0, -PUSH_MM), 'pushed to the front').toBeLessThan(SEATED_MM);
  expect(dropAt(mesh, at, 0, PUSH_MM), 'pushed to the back').toBeLessThan(SEATED_MM);
}

const { base } = DEFAULT_BIN_PARAMS;
const PLAIN: BinParams = { ...DEFAULT_BIN_PARAMS, height: 3 };
const SOLID: BinParams = { ...PLAIN, style: 'solid', base: { ...base, solid: true } };

const IN_ONE_CELL: Place = { x: 1, y: 1, width: 1, depth: 1, overhang: { right: 10.5 } };
const ACROSS_A_JUNCTION: Place = { x: 1.5, y: 1.5, width: 1, depth: 1 };
/** 73.5 mm wide, from 52.5 mm: the rest of three cells after a bin of 52.5 mm. */
const REST_OF_THREE: Place = { x: 1.5, y: 1, width: 1.5, depth: 1, overhang: { left: 10.5 } };
/** 29 mm wide: a half foot, and the narrowest one past the ridge. */
const NARROW: Place = { x: 1.5, y: 1, width: 0.5, depth: 1, overhang: { right: 8 } };

describe('a bin on the feet that its place asks for', () => {
  it.each([
    ['52.5 mm in one cell', IN_ONE_CELL, 'own'],
    ['42 mm across a junction', ACROSS_A_JUNCTION, 'half'],
    ['73.5 mm from 52.5 mm', REST_OF_THREE, 'half'],
    ['29 mm across a ridge', NARROW, 'half'],
  ] as const)(
    'holds %s',
    (_, at, feet) => {
      const { params, placeFits } = place(PLAIN, at);
      expect(placeFits.includes('halfFeet')).toBe(feet === 'half');
      expectHeld(params, at);
    },
    240_000
  );
});

const POCKET = { x: 8, y: 8, width: 24, depth: 20 };
const DESIGNS: readonly (readonly [string, BinParams])[] = [
  ['a pocket cut to the floor', { ...SOLID, cutouts: [makeCutout({ ...POCKET, cutDepth: 40 })] }],
  [
    'a pocket cut through the base',
    { ...SOLID, cutouts: [makeCutout({ ...POCKET, cutDepth: 5, depthMode: 'through' })] },
  ],
  ['magnet and screw holes', { ...PLAIN, base: { ...base, style: 'magnet_and_screw' } }],
  ['a lightweight base', { ...PLAIN, base: { ...base, lightweight: true } }],
];

describe('a design with an inside that reaches its feet', () => {
  describe.each(DESIGNS)('%s', (_, design) => {
    it.each([
      ['across a junction', ACROSS_A_JUNCTION],
      ['73.5 mm wide', REST_OF_THREE],
    ] as const)(
      'is held and exports whole %s',
      async (__, at) => {
        const { params } = place(design, at);
        expect(params.base.halfSockets).toBe(true);
        expectHeld(params, at);
        const { data } = await exportBin(params, 'stl');
        const stats = analyze(data, at.width.toString());
        expect(stats).toMatchObject({ boundaryEdges: 0, nonManifoldEdges: 0, minFinite: true });
        expect(stats.volume).toBeGreaterThan(0);
      },
      240_000
    );
  });
});
