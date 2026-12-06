/* Puts the vendored Three.js r160 module on window so the rest of the
 * page can stay classic scripts. License: vendor/three.LICENSE (MIT).
 */
import * as THREE from './three.module.js';

window.THREE = THREE;
