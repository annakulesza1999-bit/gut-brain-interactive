import test from 'node:test';
import assert from 'node:assert/strict';
import {manifest,pixels,sample} from './scripts/projection-test-helper.mjs';
import {flatHit,flatPosition} from './src/atlasProjection.js';
import {scoreBrain,normalizeBrainHit,ATLAS_VERSION} from './src/anatomyActivities.js';
test('Both original subdivisions map to valid coordinates and existing one-point scoring',()=>{
 assert.equal(manifest.atlas,ATLAS_VERSION);
 const q={brainView:'medial-left',brainTargets:[10],brainGraded:true,brainPoints:1,brainTolerance:0};
 for(const view of ['detail','whole']){const {rgba}=pixels(view);for(const id of [10,218]){const {x,y}=sample(view,id),hit=flatHit(manifest,view,rgba,x,y);assert.equal(hit.nodeId,id);assert.ok(normalizeBrainHit(q,hit));assert.equal(scoreBrain(q,hit).pointsEarned,id===10?1:0);const pos=flatPosition(manifest,view,hit.point);assert.ok(Math.abs(pos[0]-x)<.002&&Math.abs(pos[1]-y)<.002);}assert.equal(flatHit(manifest,view,rgba,-1,0),null);}
});
