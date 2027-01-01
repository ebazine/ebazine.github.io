/* 3D exercise figure. Exposes window.Fig.
   World: figure faces +X, up is +Y, its right side is +Z. Metres.
   A pose is plain numbers, so poses blend; arms and legs are solved by two-bone IK and drive a skinned body.
   Body, skin and muscle maps: body.bin and skin.jpg, made from MakeHuman's CC0 base mesh. */
import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { gunzipSync } from 'fflate';
const D = Math.PI / 180, V = (x, y, z) => new T.Vector3(x, y, z);
const THIGH = .425, SHIN = .425, UARM = .275, FARM = .268;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ease = t => t * t * (3 - 2 * t);

/* ---------- poses ---------- */
