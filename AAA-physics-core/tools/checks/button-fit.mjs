// Measure inline text (including nested labels) and icons, not just the button's outer rectangle.
// Chrome draws negative outline offsets over the button's content. scrollWidth misses this.
function inspect(selector) {
  const rows = [], issues = [];
  const px = s => parseFloat(s) || 0;
  for (const el of document.querySelectorAll(selector)) {
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height || !el.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue;
    const cs = getComputedStyle(el);
    const frame = cs.outlineStyle !== 'none' && px(cs.outlineWidth) && !cs.outlineColor.endsWith(', 0)');
    const inset = frame ? -px(cs.outlineOffset) : -Infinity;
    const sides = ['Left','Top','Right','Bottom'];
    const edge = sides.map(side => {
      const border = px(cs['border'+side+'Width']);
      return Math.max(inset, border && !cs['border'+side+'Color'].endsWith(', 0)') ? border : -Infinity);
    });
    const label = el.id ? '#' + el.id : (el.parentElement.id ? '#' + el.parentElement.id + ' > ' : '') + el.tagName + (el.classList.length ? '.' + el.classList[0] : '');
    const text = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g,' ').slice(0,48);
    const range = document.createRange();
    const walk = document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    const rects = [];
    while (walk.nextNode()) {
      const n = walk.currentNode, parent = n.parentElement;
      if (!n.data.trim() || parent.closest('svg,[data-bg],[data-deco],[data-trim],[data-marquee]') ||
          !parent.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue;
      range.setStart(n,n.data.length-n.data.trimStart().length);
      range.setEnd(n,n.data.trimEnd().length);
      rects.push(...range.getClientRects());
    }
    for (const icon of el.querySelectorAll('svg,img')) {
      if (icon.closest('[data-bg],[data-deco]') || !icon.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue;
      if (rects.length && getComputedStyle(icon).position === 'absolute') continue;
      rects.push(icon.getBoundingClientRect());
    }
    if (!rects.length) continue;
    rows.push(label);
    for (const r of rects) {
      if (!r.width || !r.height) continue;
      const gaps = [r.left-box.left,r.top-box.top,box.right-r.right,box.bottom-r.bottom];
      const side = gaps.findIndex((gap,i) => gap < -1 || gap-edge[i] < (i%2 ? -0.5 : 1.5));
      if (side < 0) continue;
      issues.push({what:label,text,why:sides[side]+' edge touches label or icon ('+gaps[side].toFixed(1)+'px to edge, '+Math.max(0,edge[side])+'px inset)'});
      break;
    }
  }
  return { count:rows.length, issues };
}

export async function buttonFit(cmd, ev, capture, selector = 'button, [role="button"], a[href]') {
  const checked = async (method,args) => {
    const r = await cmd(method,args);
    if (r.error) throw new Error(method + ' ' + r.error.message);
    return r.result;
  };
  const {root} = await checked('DOM.getDocument');
  const {nodeIds} = await checked('DOM.querySelectorAll',{nodeId:root.nodeId,selector});
  const force = forcedPseudoClasses => Promise.all(nodeIds.map(nodeId =>
    checked('CSS.forcePseudoState',{nodeId,forcedPseudoClasses})));
  const problems = [];
  let count = 0;
  try {
    for (const [state,classes] of [['default',[]],['hover',['hover']],['focus',['focus','focus-visible']]]) {
      if (classes.length) await force(classes);
      await ev('document.getAnimations().filter(a => a instanceof CSSTransition && a.effect.target.closest("button,a,[role=button]")).forEach(a=>a.finish());1');
      const measured = await ev('('+inspect.toString()+')('+JSON.stringify(selector)+')');
      if (!measured) throw Error('Could not inspect '+state+' controls');
      count += measured.count;
      if (measured.issues.length) await capture(state);
      for (const issue of measured.issues) problems.push({...issue,why:state+' '+issue.why});
    }
  } finally { await force([]); }
  return {problems,count};
}

// A browser or protocol change that stops applying pseudo-classes must not silently pass.
export async function verifyButtonCheck(cmd,ev) {
  await ev(`(() => {
    const node = document.createElement('div');
    node.id = 'fitFixture';
    node.innerHTML = '<style>#edgeProbe{position:fixed;top:0;left:0;display:inline-flex;padding:0;border:0;outline:none}#edgeProbe:focus-visible,#edgeProbe:hover{outline:2px solid white;outline-offset:-2px}</style><button id="edgeProbe"><span>MENU</span></button>';
    document.body.append(node);
    return true;
  })()`);
  try {
    const check = () => buttonFit(cmd, ev, async () => {}, '#edgeProbe');
    const { problems } = await check();
    for (const state of ['hover','focus']) {
      if (!problems.some(p => p.why.startsWith(state))) throw Error('Button check missed a known '+state+' collision');
    }
    await ev("document.querySelector('#edgeProbe').style.padding='10px 16px'");
    const fixed = await check();
    if (fixed.count !== 3 || fixed.problems.length) throw Error('Button check rejected the padded control');
  } finally { await ev("document.getElementById('fitFixture').remove();1"); }
}
