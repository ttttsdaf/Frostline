import * as T from 'three';
import records from './rig.json' with {type:'json'};
export function makeRig(){
  const scene=new T.Group();
  for(const {name,translation,extras} of records){
    const m=new T.Mesh();
    m.position.fromArray(translation);
    m.name=name;
    m.userData=structuredClone(extras);
    scene.add(m);
  }
  return {scene};
}
