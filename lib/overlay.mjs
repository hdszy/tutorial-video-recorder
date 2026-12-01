// 教学增强层：录制专用注入，不修改业务代码
// 提供 window.__teach.* API：光标、点击波纹、聚光高亮、字幕、步骤徽标、章节卡、版本戳
//
// 字幕说明：默认【不把字幕烧进画面】。字幕只由 exportSegments 输出 .srt，
// 播放器加载外挂字幕即可——画面里再画一条会和播放器字幕叠成「双字幕」。
// 确有需要（甲方要求硬字幕）时调用 teach.burnCaption(page, true) 打开。
export const OVERLAY_INSTALL = () => {
  if (window.__teachInstalled) return;
  window.__teachInstalled = true;
  window.__teachCaptionBurn = false;

  const CSS = `
  #__teach_root{position:fixed;inset:0;pointer-events:none;z-index:2147483400;font-family:"Microsoft YaHei","PingFang SC",sans-serif}
  #__teach_root *{box-sizing:border-box}
  #__t_cursor{position:absolute;left:0;top:0;width:26px;height:36px;transform:translate(-3px,-2px);transition:none;will-change:transform;filter:drop-shadow(0 2px 4px rgba(0,0,0,.35));opacity:0}
  #__t_cursor.show{opacity:1}
  #__t_cursor.press{transform:translate(-3px,-2px) scale(.86)}
  #__t_ripple{position:absolute;width:18px;height:18px;border-radius:50%;border:3px solid rgba(255,107,26,.95);opacity:0;transform:translate(-50%,-50%)}
  #__t_spot{position:absolute;border:3px solid #ff6b1a;border-radius:10px;box-shadow:0 0 0 9999px rgba(6,12,24,.5);opacity:0;transition:opacity .14s ease}
  #__t_spot.on{opacity:1}
  #__t_spot_label{position:absolute;left:0;top:0;transform:translateY(-130%);background:#ff6b1a;color:#fff;font-size:20px;line-height:1;padding:8px 14px;border-radius:6px;white-space:nowrap;font-weight:600;opacity:0;transition:opacity .2s ease}
  #__t_spot.on #__t_spot_label{opacity:1}
  #__t_caption{position:absolute;left:50%;bottom:56px;transform:translateX(-50%);max-width:1360px;background:rgba(8,14,26,.86);color:#fff;font-size:33px;line-height:1.45;padding:18px 34px;border-radius:14px;text-align:center;opacity:0;transition:opacity .22s ease;letter-spacing:.5px;backdrop-filter:blur(2px)}
  #__t_caption.on{opacity:1}
  #__t_caption b{color:#ffd166;font-weight:700}
  @media (max-width: 760px){
    #__t_caption{font-size:20px;line-height:1.5;padding:12px 18px;bottom:104px;max-width:92vw;border-radius:10px;letter-spacing:0}
    #__t_step{display:none!important}
    #__t_spot_label{display:none!important}
    #__t_stamp{display:none!important}
    #__t_chapter .k{font-size:14px;margin-bottom:12px}
    #__t_chapter .k::before{width:5px;height:18px}
    #__t_chapter .t{font-size:32px;letter-spacing:1px}
    #__t_chapter .s{font-size:15px;margin-top:10px}
  }
  #__t_step{position:absolute;left:40px;bottom:64px;display:flex;align-items:center;gap:10px;background:rgba(8,14,26,.72);color:#fff;font-size:18px;padding:8px 16px;border-radius:999px;opacity:0;transition:opacity .2s ease}
  #__t_step.on{opacity:1}
  #__t_step .dots{display:flex;gap:6px}
  #__t_step .dot{width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.35)}
  #__t_step .dot.on{background:#ff6b1a}
  #__t_chapter{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(1200px 600px at 20% 10%,#16386b 0%,#0b1b33 45%,#07101f 100%);opacity:0;transition:opacity .35s ease}
  #__t_chapter.on{opacity:1}
  #__t_chapter .k{display:flex;align-items:center;gap:14px;font-size:26px;line-height:1.4;color:#9dc3ef;letter-spacing:2px;margin-bottom:26px}
  #__t_chapter .k::before{content:'';width:8px;height:36px;border-radius:4px;background:linear-gradient(180deg,#ffd166,#ff9f1c)}
  #__t_chapter .t{font-size:76px;line-height:1.2;color:#fff;font-weight:800;letter-spacing:3px}
  #__t_chapter .s{font-size:30px;line-height:1.5;color:#b9d3ee;margin-top:22px;letter-spacing:1px}
  #__t_stamp{position:absolute;left:40px;bottom:22px;font-size:16px;color:rgba(255,255,255,.75);background:rgba(8,14,26,.55);padding:6px 12px;border-radius:6px;opacity:0;transition:opacity .2s ease}
  #__t_stamp.on{opacity:1}
  html,body,*{cursor:none !important}
  `;

  const mount = () => {
    if (document.getElementById('__teach_root')) return;
    const style = document.createElement('style');
    style.id = '__teach_style';
    style.textContent = CSS;
    document.head.appendChild(style);

    const root = document.createElement('div');
    root.id = '__teach_root';
    root.innerHTML = `
      <div id="__t_spot"><div id="__t_spot_label"></div></div>
      <div id="__t_ripple"></div>
      <svg id="__t_cursor" viewBox="0 0 26 36" xmlns="http://www.w3.org/2000/svg">
        <path d="M2 2 L2 28 L8.5 22.5 L12.5 32 L17 30 L13 20.5 L22 20.5 Z"
              fill="#ffffff" stroke="#1a1a1a" stroke-width="2" stroke-linejoin="round"/>
      </svg>
      <div id="__t_caption"></div>
      <div id="__t_step"><span class="txt"></span><span class="dots"></span></div>
      <div id="__t_chapter"><div class="k"></div><div class="t"></div><div class="s"></div></div>
      <div id="__t_stamp"></div>
    `;
    document.body.appendChild(root);
  };

  const q = (id) => document.getElementById(id);
  const api = {
    cursor: { x: 960, y: 540 },
    _setCursor(x, y) {
      api.cursor.x = x;
      api.cursor.y = y;
      const el = q('__t_cursor');
      if (el) {
        el.style.transform = `translate(${x - 3}px, ${y - 2}px)`;
        el.classList.add('show');
      }
    },
    press(on) {
      const el = q('__t_cursor');
      if (el) el.classList.toggle('press', !!on);
    },
    ripple(x, y) {
      const el = q('__t_ripple');
      if (!el) return;
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      el.style.opacity = '0';
      el.getAnimations().forEach((a) => a.cancel());
      el.animate(
        [
          { opacity: 0.95, width: '18px', height: '18px', borderWidth: '3px' },
          { opacity: 0, width: '78px', height: '78px', borderWidth: '1px' },
        ],
        { duration: 620, easing: 'cubic-bezier(.2,.7,.3,1)' },
      );
    },
    highlight(rect, label, pad = 8) {
      const el = q('__t_spot');
      const lb = q('__t_spot_label');
      if (!el) return;
      if (!rect) { el.classList.remove('on'); return; }
      el.style.left = (rect.x - pad) + 'px';
      el.style.top = (rect.y - pad) + 'px';
      el.style.width = (rect.width + pad * 2) + 'px';
      el.style.height = (rect.height + pad * 2) + 'px';
      lb.textContent = label || '';
      lb.style.display = label ? 'block' : 'none';
      el.classList.add('on');
    },
    // 跟随元素：每 60ms 重新测量，页面动画/滚动/重渲染时框不会错位
    // desc: { selector, fallbackSelector, text, tag, nth }
    highlightDescriptor(desc, label, pad = 6, clipDesc = null) {
      const el = q('__t_spot');
      const lb = q('__t_spot_label');
      if (!el) return;
      clearInterval(api._watch);
      el.classList.remove('on');
      let first = true;

      const find = (d) => {
        if (!d) return null;
        if (d.text && d.tag) {
          const list = Array.from(document.querySelectorAll(d.tag))
            .filter((n) => (n.textContent || '').includes(d.text) && n.offsetWidth > 0 && n.offsetHeight > 0);
          list.sort((a, b) => a.offsetWidth * a.offsetHeight - b.offsetWidth * b.offsetHeight);
          if (list[d.nth || 0]) return list[d.nth || 0];
        }
        if (d.selector) {
          const n = document.querySelector(d.selector);
          if (n) return n;
        }
        if (d.fallbackSelector) {
          return document.querySelector(d.fallbackSelector);
        }
        return null;
      };

      const apply = () => {
        const target = find(desc);
        if (!target) { el.classList.remove('on'); return; }
        let r = target.getBoundingClientRect();
        const clipEl = clipDesc ? find(clipDesc) : null;
        if (clipEl) {
          const c = clipEl.getBoundingClientRect();
          const x1 = Math.max(r.left, c.left);
          const y1 = Math.max(r.top, c.top);
          const x2 = Math.min(r.right, c.right);
          const y2 = Math.min(r.bottom, c.bottom);
          r = { x: x1, y: y1, width: Math.max(0, x2 - x1), height: Math.max(0, y2 - y1) };
        }
        el.style.left = (r.x - pad) + 'px';
        el.style.top = (r.y - pad) + 'px';
        el.style.width = (r.width + pad * 2) + 'px';
        el.style.height = (r.height + pad * 2) + 'px';
        const isInView = r.y + r.height > 0 && r.y < window.innerHeight && r.width > 0 && r.height > 0;
        lb.textContent = label || '';
        lb.style.display = label ? 'block' : 'none';
        if (label) {
          const chipW = lb.offsetWidth || 120;
          const chipH = lb.offsetHeight || 36;
          if (r.width + pad * 2 + chipW + 24 < window.innerWidth && r.width < 520) {
            // 窄元素：标签放到右侧，避免压住内容
            lb.style.transform = 'none';
            lb.style.left = (r.width + pad * 2 + 12) + 'px';
            lb.style.top = '0px';
          } else if (r.y >= 70) {
            lb.style.transform = 'translateY(-130%)';
            lb.style.left = Math.max(0, r.width + pad * 2 - chipW) + 'px';
            lb.style.top = '0px';
          } else {
            lb.style.transform = 'none';
            lb.style.left = '10px';
            lb.style.top = (chipH > 0 ? 10 : 10) + 'px';
          }
        }
        if (first) {
          first = false;
          setTimeout(() => el.classList.toggle('on', isInView), 70);
        } else {
          el.classList.toggle('on', isInView);
        }
      };
      apply();
      api._watch = setInterval(apply, 60);
    },
    highlightSelector(selector, label, pad = 6, clipSelector = null) {
      api.highlightDescriptor({ selector }, label, pad, clipSelector ? { selector: clipSelector } : null);
    },
    clearHighlight() {
      clearInterval(api._watch);
      const el = q('__t_spot');
      if (el) el.classList.remove('on');
    },
    caption(html) {
      // 默认关闭：字幕只出 .srt，避免与播放器字幕叠成两条
      if (!window.__teachCaptionBurn) return;
      const el = q('__t_caption');
      if (!el) return;
      const spot = q('__t_spot');
      if (html) {
        el.innerHTML = html;
        el.classList.add('on');
        el.style.bottom = '56px';   // 每次先复位，避免上一段"上移避让高亮"的样式残留到后续字幕
        // 字幕与高亮重叠时上移
        requestAnimationFrame(() => {
          if (!spot || !spot.classList.contains('on')) return;
          const c = el.getBoundingClientRect();
          const s = spot.getBoundingClientRect();
          const overlap = !(c.right < s.left || c.left > s.right || c.bottom < s.top || c.top > s.bottom);
          el.style.bottom = overlap ? '50%' : '56px';
        });
      } else {
        el.classList.remove('on');
      }
    },
    burnCaption(on) {
      window.__teachCaptionBurn = !!on;
      if (!on) {
        const el = q('__t_caption');
        if (el) el.classList.remove('on');
      }
    },
    step(index, total) {
      const el = q('__t_step');
      if (!el) return;
      if (!index) { el.classList.remove('on'); return; }
      el.querySelector('.txt').textContent = `步骤 ${index} / ${total}`;
      const dots = el.querySelector('.dots');
      dots.innerHTML = Array.from({ length: total }, (_, i) => `<span class="dot${i < index ? ' on' : ''}"></span>`).join('');
      el.classList.add('on');
    },
    chapter(kicker, title, subtitle) {
      const el = q('__t_chapter');
      if (!el) return;
      if (!title) { el.classList.remove('on'); return; }
      el.querySelector('.k').textContent = kicker || '';
      el.querySelector('.t').textContent = title;
      el.querySelector('.s').textContent = subtitle || '';
      el.classList.add('on');
    },
    stamp(text) {
      const el = q('__t_stamp');
      if (!el) return;
      el.textContent = text;
      el.classList.add('on');
    },
  };

  window.__teach = api;
  window.addEventListener('mousemove', (e) => api._setCursor(e.clientX, e.clientY), true);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
  // 防止被前端框架重建 body 时丢失
  setInterval(() => {
    if (!document.getElementById('__teach_root')) mount();
  }, 1000);
};
