// Diagnostics only. Read asynchronously, drop measurements across a GPU clock reset.
export function probe(renderer, passes) {
  if (!new URLSearchParams(location.search).has('profile')) return;
  const gl=renderer.getContext(), ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if(!ext)return;
  const pending=[], result=window.r3diag=[];
  for(const [key,pass] of Object.entries(passes)){
    const draw=pass.render.bind(pass);
    pass.render=(...args)=>{
      if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        for(const [q] of pending)gl.deleteQuery(q);
        pending.length=0;
      }
      while(pending.length && gl.getQueryParameter(pending[0][0],gl.QUERY_RESULT_AVAILABLE)){
        const [q,k,phase,ms]=pending.shift();
        result.push([k,phase,ms,gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6]);
        gl.deleteQuery(q);
      }
      const q=gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT,q);
      const then=performance.now();
      draw(...args);
      const ms=performance.now()-then;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      pending.push([q,key,window.phase,ms]);
    }
  }
}

