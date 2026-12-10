const b=document.querySelector('#theme');function sync(){const d=document.documentElement.dataset.theme==='dark';b.textContent=d?'◐ Light':'◐ Dark';b.setAttribute('aria-label',d?'Switch to light mode':'Switch to dark mode')}sync();b.addEventListener('click',()=>{const t=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=t;try{localStorage.setItem('vss-theme',t)}catch(e){}sync()});const q=document.querySelector('#search'),s=document.querySelector('#subject');if(q&&s){function filter(){let count=0;document.querySelectorAll('.research-card').forEach(c=>{c.hidden=!(c.textContent.toLowerCase().includes(q.value.trim().toLowerCase())&&(!s.value||c.dataset.subject===s.value));if(!c.hidden)count++});document.querySelector('#empty').hidden=count!==0}q.addEventListener('input',filter);s.addEventListener('change',filter)}
// Shared navigation: also covers previously generated word pages.
{const nav=document.querySelector("nav");if(nav&&!nav.querySelector('a[href="/short/"]')){const a=document.createElement("a");a.href="/short/";a.textContent="Short";nav.prepend(a)}}

// Site-wide, on-demand MathJax. TeX remains readable if MathJax is unavailable.
(()=>{
  let loading, queue=Promise.resolve();
  function load(){
    if(!loading){
      window.MathJax={tex:{inlineMath:[['\\(','\\)']],displayMath:[['\\[','\\]']],packages:{'[-]':['autoload','require']}},startup:{typeset:false}};
      // Self-hosted MathJax (works offline); the CDN remains a fallback.
      const add=(src)=>new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src=src;
        script.onload=()=>window.MathJax.startup.promise.then(resolve,reject);
        script.onerror=()=>{script.remove();reject(new Error('MathJax unavailable: '+src))};
        document.head.append(script);
      });
      const config=window.MathJax;
      loading=add('/assets/vendor/mathjax/3.2.2/tex-chtml.js').catch(()=>{window.MathJax=config;return add('https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-chtml.js')});
    }
    return loading;
  }
  window.vssTypeset=(root=document.body)=>{
    if(!root || !/\\\(|\\\[/.test(root.textContent))return Promise.resolve();
    queue=queue.then(()=>load()).then(()=>window.MathJax.typesetPromise([root])).catch(e=>console.warn('Math rendering unavailable; TeX retained.',e));
    return queue;
  };
  window.vssTypeset();
})();
