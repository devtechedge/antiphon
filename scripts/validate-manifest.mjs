#!/usr/bin/env node
// Validates blender/manifest.json against the real GLB files and the runtime contract.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const ROOT = process.cwd();
const MANIFEST_PATH = path.join(ROOT, 'blender', 'manifest.json');

const REQUIRED = {
  cavern: ['ENV_Cavern', 'ENV_TidePool'],
  organ: [
    'ORG_Case',
    'ORG_Pipes_Unda',
    'ORG_Pipes_Vox',
    'ORG_Pipes_Vitrum',
    'ORG_Pipes_Tonitrus',
    'ORG_Console',
    'ORG_Key_C3',
    'ORG_Key_Cs3',
    'ORG_Key_D3',
    'ORG_Key_Ds3',
    'ORG_Key_E3',
    'ORG_Key_F3',
    'ORG_Key_Fs3',
    'ORG_Key_G3',
    'ORG_Key_Gs3',
    'ORG_Key_A3',
    'ORG_Key_As3',
    'ORG_Key_B3',
    'ORG_Key_C4',
    'ORG_Key_Cs4',
    'ORG_Key_D4',
    'ORG_Key_Ds4',
    'ORG_Key_E4',
    'ORG_Key_F4',
    'ORG_Key_Fs4',
    'ORG_Key_G4',
    'ORG_Key_Gs4',
    'ORG_Key_A4',
    'ORG_Key_As4',
    'ORG_Key_B4',
    'STOP_VOX',
    'STOP_UNDA',
    'STOP_VITRUM',
    'STOP_TONITRUS',
    'GAUGE_NEEDLE',
    'MECH_SwellL',
    'MECH_SwellR',
  ],
  tideworks: ['MECH_Turbine', 'ROTOR_Turbine', 'WHEEL_Sluice', 'MECH_BellowsA', 'MECH_BellowsB', 'MECH_BellowsC', 'MECH_Sump'],
  props: ['LIT_Candles', 'PROP_Kelp', 'PROP_Floats'],
};

const errors = [];
const fail = (msg) => errors.push(msg);

function readGlbJson(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') {
    throw new Error(`${filePath} is not a GLB file`);
  }
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32LE(offset);
    const type = buf.readUInt32LE(offset + 4);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    if (type === 0x4e4f534a) {
      return { json: JSON.parse(data.toString('utf8')), bytes: buf.length };
    }
    offset += 8 + length;
  }
  throw new Error(`${filePath} has no JSON chunk`);
}

function countTriangles(json) {
  let triangles = 0;
  const accessors = json.accessors ?? [];
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      const mode = primitive.mode ?? 4;
      if (mode !== 4) continue;
      let count = 0;
      if (primitive.indices !== undefined) count = accessors[primitive.indices]?.count ?? 0;
      else count = accessors[primitive.attributes?.POSITION]?.count ?? 0;
      triangles += Math.floor(count / 3);
    }
  }
  return triangles;
}

if (!fs.existsSync(MANIFEST_PATH)) {
  console.error(`[validate-manifest] FAIL: missing ${MANIFEST_PATH}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
if (manifest.placeholder === true) fail('manifest.json is still the development placeholder');

let totalTriangles = 0;
let totalBytes = 0;
const grandNodes = [];

for (const key of ['cavern', 'organ', 'tideworks', 'props']) {
  const entry = manifest.files?.[key];
  if (!entry) {
    fail(`files.${key} missing from manifest`);
    continue;
  }
  const filePath = path.join(ROOT, entry.path ?? '');
  if (!fs.existsSync(filePath)) {
    fail(`${entry.path} does not exist`);
    continue;
  }
  const { json, bytes } = readGlbJson(filePath);
  if (entry.bytes !== bytes) fail(`${key}: manifest bytes ${entry.bytes} != on-disk ${bytes}`);
  const triangles = countTriangles(json);
  if (entry.triangles !== triangles) fail(`${key}: manifest triangles ${entry.triangles} != computed ${triangles}`);
  if (json.asset?.generator && /blender|bpy|cycles/i.test(json.asset.generator)) {
    fail(`${key}: GLB asset.generator still names a build tool: ${json.asset.generator}`);
  }
  const jsonText = JSON.stringify(json);
  if (/blender|bpy|cycles/i.test(jsonText)) fail(`${key}: GLB JSON contains a build-tool name`);
  const nodeNames = new Set((json.nodes ?? []).map((n) => n.name).filter(Boolean));
  const materialNames = new Set((json.materials ?? []).map((m) => m.name).filter(Boolean));
  for (const required of REQUIRED[key]) {
    if (!nodeNames.has(required)) fail(`${key}: missing required node ${required}`);
  }
  for (const node of entry.nodes ?? []) {
    if (!nodeNames.has(node)) fail(`${key}: manifest node ${node} not present in GLB`);
  }
  for (const material of entry.materials ?? []) {
    if (!materialNames.has(material)) fail(`${key}: manifest material ${material} not present in GLB`);
  }
  if (entry.extensionsUsed) {
    const actual = [...(json.extensionsUsed ?? [])].sort();
    const listed = [...entry.extensionsUsed].sort();
    if (JSON.stringify(actual) !== JSON.stringify(listed)) {
      fail(`${key}: extensionsUsed mismatch manifest=${JSON.stringify(listed)} actual=${JSON.stringify(actual)}`);
    }
  }
  totalTriangles += triangles;
  totalBytes += bytes;
  grandNodes.push(...nodeNames);
  console.log(
    `[validate-manifest] ${key}: bytes=${bytes} triangles=${triangles} nodes=${nodeNames.size} materials=${materialNames.size} generator="${json.asset?.generator ?? ''}"`,
  );
}

if (manifest.totals?.triangles !== totalTriangles) {
  fail(`totals.triangles ${manifest.totals?.triangles} != sum ${totalTriangles}`);
}

const anchors = manifest.anchors ?? {};
for (const rank of ['unda', 'vox', 'vitrum']) {
  const list = anchors.pipeMouths?.[rank];
  if (!Array.isArray(list) || list.length !== 24) {
    fail(`anchors.pipeMouths.${rank} must have 24 entries, got ${Array.isArray(list) ? list.length : 'none'}`);
    continue;
  }
  const midis = list.map((a) => a.midi).sort((a, b) => a - b);
  for (let i = 0; i < 24; i += 1) {
    if (midis[i] !== 48 + i) fail(`anchors.pipeMouths.${rank} missing midi ${48 + i}`);
  }
  for (const [i, anchor] of list.entries()) {
    if (!Array.isArray(anchor.position) || anchor.position.length !== 3 || anchor.position.some((n) => !Number.isFinite(n))) {
      fail(`anchors.pipeMouths.${rank}[${i}] has an invalid position`);
    }
  }
}
const tonitrus = anchors.pipeMouths?.tonitrus;
if (!Array.isArray(tonitrus) || tonitrus.length < 1) {
  fail('anchors.pipeMouths.tonitrus must have at least one entry');
} else {
  for (const [i, anchor] of tonitrus.entries()) {
    if (!Array.isArray(anchor.position) || anchor.position.length !== 3 || anchor.position.some((n) => !Number.isFinite(n))) {
      fail(`anchors.pipeMouths.tonitrus[${i}] has an invalid position`);
    }
  }
}
for (const hotspot of ['console', 'vitrum', 'turbine', 'oculus']) {
  const pos = anchors.hotspots?.[hotspot];
  if (!Array.isArray(pos) || pos.length !== 3 || pos.some((n) => !Number.isFinite(n))) {
    fail(`anchors.hotspots.${hotspot} must be [x,y,z]`);
  }
}

if (totalBytes > 40 * 1024 * 1024) fail(`total GLB payload ${totalBytes} exceeds 40 MB budget`);
if (totalTriangles > 650000) fail(`total triangles ${totalTriangles} exceeds HIGH budget 650000`);

if (errors.length > 0) {
  console.error(`[validate-manifest] FAIL (${errors.length} problem${errors.length === 1 ? '' : 's'}):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(
  `[validate-manifest] PASS: 4 GLBs, ${totalBytes} bytes, ${totalTriangles} triangles, anchors unda=${anchors.pipeMouths.unda.length} vox=${anchors.pipeMouths.vox.length} vitrum=${anchors.pipeMouths.vitrum.length} tonitrus=${anchors.pipeMouths.tonitrus.length}`,
);
