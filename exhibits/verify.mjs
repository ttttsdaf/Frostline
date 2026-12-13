import assert from 'node:assert/strict';
import test from 'node:test';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { createExhibits } from '../exhibits.js';

// Local, deterministic mesh guard. It checks sampled points, not continuous triangle clearance.
test('the shell is closed, the specimen samples stay inside it, and site placement remains free', () => {
  const e=createExhibits();
  try {
    assert.equal(e.objects.length,2);
    for (const root of e.objects) {
      const rig=root.children[0];
      const [back,artifact,front]=rig.children;
      assert.equal(back.geometry,front.geometry);
      const edges=new Map();
      const triangles=front.geometry.index.array;
      for(let i=0;i<triangles.length;i++){
        const from=triangles[i], to=triangles[i%3===2?i-2:i+1];
        const key=Math.min(from,to)+':'+Math.max(from,to);
        const pair=edges.get(key)??[0,0];
        pair[Number(from<to)]++;
        edges.set(key,pair);
      }
      for(const pair of edges.values()) assert.deepEqual(pair,[1,1]);
      for(const mesh of rig.children)for(const attr of Object.values(mesh.geometry.attributes))
        assert.ok(attr.array.every(Number.isFinite),mesh.name);

      const shell=new Mesh(front.geometry,new MeshBasicMaterial({side:DoubleSide}));
      const points=new Map(),ray=new Raycaster();
      artifact.updateMatrix();
      const pos=artifact.geometry.attributes.position;
      for(let i=0;i<pos.count;i++){
        const p=new Vector3().fromBufferAttribute(pos,i).applyMatrix4(artifact.matrix);
        points.set(p.toArray().map(n=>n.toFixed(5)).join(','),p);
      }
      let min=Infinity;
      for(const point of points.values()){
        if(point.lengthSq()<1e-12)continue;
        ray.ray.direction.copy(point).normalize();
        const hit=ray.intersectObject(shell,false)[0];
        assert.ok(hit,artifact.name+' has a gap in the shell');
        min=Math.min(min,hit.distance-point.length());
      }
      shell.material.dispose();
      assert.ok(min>0,artifact.name+' penetrates the shell');
      console.log(root.name,points.size,'vertex samples, min radial clearance',min);
      root.position.set(3,6,1);
      e.update(12,{active:true,x:.25,y:.4},true);
      rig.updateMatrix();
      const still=rig.matrix.clone();
      e.update(14,{active:true,x:-.7,y:.1},true);
      rig.updateMatrix();
      assert.deepEqual(root.position.toArray(),[3,6,1]);
      assert.ok(still.equals(rig.matrix));
    }
  } finally {
    e.dispose();
  }
});
