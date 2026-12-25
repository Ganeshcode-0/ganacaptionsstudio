/* Gana Captions Studio — exact 16-template renderer from the supplied master library. */
(function (root) {
  'use strict';
  const STAR_SVG = (size) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="#FFFFFF"><path d="M12 0L14.4 9.6L24 12L14.4 14.4L12 24L9.6 14.4L0 12L9.6 9.6L12 0Z"/></svg>`;
  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
const TEMPLATES = [
        {
          id: 'sapphire_script_glow',
          clipRef: 'Clip 1 · VID_220041',
          name: 'Sapphire Script Glow',
          category: 'script',
          l1: 'inside of',
          l2: 'Premiere',
          l3: 'Pro',
          fonts: 'Montserrat Bold + Great Vibes Script',
          colors: '#F5F7FA + #3B5BFF Indigo Glow',
          motion: 'Soft Blur-In + Indigo Script Bloom + Sparkles',
          baseDur: 2.8,
          schema: {
            line1: { font: 'Montserrat', weight: 700, color: '#F5F7FA', opacity: 0.9 },
            line2: { font: 'Great Vibes', color: '#4B6BFF', glow: '0 0 18px #3B5BFF', overlap: true },
            line3: { font: 'Great Vibes', color: '#FFFFFF', align: 'right', sparkles: true },
            motion: 'blur_focus_script_bloom'
          },
          render(l1, l2, l3, big) {
            const s1 = big ? '34px' : '21px';
            const s2 = big ? '54px' : '34px';
            const s3 = big ? '34px' : '21px';
            const st = big ? 16 : 11;
            return `
              <div class="relative inline-flex flex-col items-center justify-center select-none leading-none">
                <div class="k-c1-top" style="font-family:'Montserrat','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${s1};letter-spacing:-0.02em;color:#F5F7FA;text-shadow:0 0 12px rgba(255,255,255,0.35),0 4px 14px rgba(0,0,0,0.9);">${esc(l1)}</div>
                <div class="k-c1-script relative" style="margin-top:-0.42em;font-family:'Great Vibes','Alex Brush','Noto Sans Telugu',cursive;font-size:${s2};color:#4B6BFF;text-shadow:0 0 16px rgba(59,91,255,0.95),0 0 32px rgba(59,91,255,0.65),0 4px 12px rgba(0,0,0,0.95);">${esc(l2)}</div>
                ${l3 ? `<div class="k-c1-script" style="margin-top:-0.36em;margin-left:1.9em;font-family:'Great Vibes','Noto Sans Telugu',cursive;font-size:${s3};color:#FFFFFF;text-shadow:0 0 12px rgba(255,255,255,0.7),0 3px 10px rgba(0,0,0,0.95);">${esc(l3)}</div>` : ''}
                <span class="sparkle-star" style="top:18%;right:-10%;">${STAR_SVG(st)}</span>
                <span class="sparkle-star" style="bottom:8%;left:-12%;animation-delay:0.35s;">${STAR_SVG(Math.round(st * 0.8))}</span>
              </div>
            `;
          }
        },
        {
          id: 'molten_gold_sparkle',
          clipRef: 'Clip 2 · VID_215949',
          name: 'Molten Gold Sparkle',
          category: 'script',
          l1: 'The Audio',
          l2: 'Muffle',
          l3: 'effect',
          fonts: 'Inter Bold + Great Vibes Gold Script',
          colors: '#FFFFFF + #FCD34D→#EA580C Gold',
          motion: 'Deblur Rise + Molten Gold Bloom + Stars',
          baseDur: 3.0,
          schema: {
            line1: { font: 'Inter', weight: 700, color: '#FFFFFF' },
            line2: { font: 'Great Vibes', gradient: ['#FEF08A', '#F59E0B', '#EA580C'], glow: 'rgba(245,158,11,0.75)', sparkles: true },
            line3: { font: 'Inter', weight: 700, color: '#FFFFFF', tuckedBelow: true },
            motion: 'noir_gold_deblur_sparkle'
          },
          render(l1, l2, l3, big) {
            const s1 = big ? '38px' : '23px';
            const s2 = big ? '58px' : '36px';
            const s3 = big ? '24px' : '15px';
            const st = big ? 16 : 11;
            return `
              <div class="relative inline-flex flex-col items-center justify-center select-none leading-none">
                <div class="k-c2-top" style="font-family:'Inter','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${s1};letter-spacing:-0.02em;color:#FFFFFF;text-shadow:0 4px 16px rgba(0,0,0,0.95);">${esc(l1)}</div>
                <div class="k-c2-gold" style="margin-top:-0.34em;font-family:'Great Vibes','Noto Sans Telugu',cursive;font-size:${s2};background:linear-gradient(180deg,#FEF08A 10%,#F59E0B 55%,#EA580C 100%);-webkit-background-clip:text;background-clip:text;color:transparent;padding:0 6px;">${esc(l2)}</div>
                ${l3 ? `<div class="k-c2-eff" style="margin-top:-0.65em;font-family:'Inter','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${s3};color:#FFFFFF;text-shadow:0 3px 12px rgba(0,0,0,0.95);position:relative;z-index:2;">${esc(l3)}</div>` : ''}
                <span class="sparkle-star" style="top:32%;left:4%;">${STAR_SVG(st)}</span>
                <span class="sparkle-star" style="bottom:6%;right:-6%;animation-delay:0.3s;">${STAR_SVG(Math.round(st * 0.85))}</span>
              </div>
            `;
          }
        },
        {
          id: 'flame_dot_creator',
          clipRef: 'Clip 3 · VID_215859',
          name: 'Flame Dot Creator',
          category: 'creator',
          l1: "here's how",
          l2: 'you can',
          l3: 'Create',
          fonts: 'Poppins ExtraBold + Dancing Script',
          colors: '#FFFFFF + #FF6B1A Flame + Dot',
          motion: 'Tight Stack Pop + Orange Dot + Cursive Sweep',
          baseDur: 2.7,
          schema: {
            line1: { font: 'Poppins', weight: 800, color: '#FFFFFF', sizeRatio: 0.72 },
            line2: { font: 'Poppins', weight: 800, color: '#FFFFFF', accentPeriod: '#FF6B1A' },
            line3: { font: 'Dancing Script', weight: 700, color: '#FF6B1A', overlap: true },
            motion: 'creator_pop_blur_out'
          },
          render(l1, l2, l3, big) {
            const s1 = big ? '26px' : '16px';
            const s2 = big ? '38px' : '24px';
            const s3 = big ? '42px' : '27px';
            return `
              <div class="inline-flex flex-col items-center justify-center text-center select-none leading-[0.86]">
                <div class="k-c3-stack" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:800;font-size:${s1};letter-spacing:-0.03em;color:#FFFFFF;text-shadow:0 3px 12px rgba(0,0,0,0.9);">${esc(l1)}</div>
                <div class="k-c3-stack" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:800;font-size:${s2};letter-spacing:-0.03em;color:#FFFFFF;text-shadow:0 4px 16px rgba(0,0,0,0.95);">${esc(l2)}<span style="color:#FF6B1A;">.</span></div>
                ${l3 ? `<div class="k-c3-cursive" style="margin-top:-0.28em;font-family:'Dancing Script','Noto Sans Telugu',cursive;font-weight:700;font-size:${s3};color:#FF6B1A;text-shadow:0 0 14px rgba(255,107,26,0.5),0 4px 12px rgba(0,0,0,0.95);">${esc(l3)}</div>` : ''}
              </div>
            `;
          }
        },
        {
          id: 'clean_word_drop',
          clipRef: 'Clip 4 · VID_215821',
          name: 'Clean Word Drop',
          category: 'impact',
          l1: "I wouldn't",
          l2: 'even',
          l3: '',
          fonts: 'Poppins ExtraBold (Pure Minimal)',
          colors: '#FFFFFF Pure Crisp + Soft Shadow',
          motion: '2-Beat Rapid Word Drop',
          baseDur: 2.4,
          schema: {
            font: 'Poppins', weight: 800, color: '#FFFFFF', lineHeight: 0.94,
            shadow: '0 4px 18px rgba(0,0,0,0.65)', motion: 'rapid_word_drop'
          },
          render(l1, l2, l3, big) {
            const s = big ? '38px' : '24px';
            return `
              <div class="inline-flex flex-col items-center justify-center text-center select-none leading-[0.95]">
                <div class="k-c4-1" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:800;font-size:${s};letter-spacing:-0.03em;color:#FFFFFF;text-shadow:0 4px 16px rgba(0,0,0,0.85);">${esc(l1)}</div>
                ${l2 ? `<div class="k-c4-2" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:800;font-size:${s};letter-spacing:-0.03em;color:#FFFFFF;text-shadow:0 4px 16px rgba(0,0,0,0.85);">${esc(l2)}</div>` : ''}
                ${l3 ? `<div class="k-c4-2" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:800;font-size:${s};letter-spacing:-0.03em;color:#FFFFFF;">${esc(l3)}</div>` : ''}
              </div>
            `;
          }
        },
        {
          id: 'clip5a_orange_3d_editorial',
          clipRef: 'Clip 5A · VID_215744',
          name: 'Orange 3D Editorial',
          category: 'editorial',
          l1: 'this',
          l2: '3D text',
          l3: 'effect',
          fonts: 'Playfair Display Regular Italic + Montserrat ExtraBold',
          colors: '#FFFFFF Thin Serif + #FF981A Orange + #FFFFFF Sans',
          motion: '3D Z-Depth Camera Pull-Back (Serif Recedes → Orange/White Lock)',
          baseDur: 3.0,
          schema: {
            line1: { font: 'Playfair Display', italic: true, weight: 400, color: '#FFFFFF', zFly: true },
            line2: { font: 'Montserrat', weight: 800, color: '#FF981A', zFly: true },
            line3: { font: 'Montserrat', weight: 800, color: '#FFFFFF', tuckedRight: true },
            motion: '3d_z_camera_pullback'
          },
          render(l1, l2, l3, big) {
            const s1 = big ? '46px' : '28px';
            const s2 = big ? '38px' : '23px';
            const s3 = big ? '36px' : '22px';
            return `
              <div class="k-c5a-3d-group inline-flex flex-col items-start justify-center select-none leading-[0.84] px-2">
                ${l1 ? `<div class="k-c5a-3d-serif" style="font-family:'Playfair Display','Noto Sans Telugu',serif;font-style:italic;font-weight:400;font-size:${s1};color:#FFFFFF;text-shadow:0 0 12px rgba(255,255,255,0.45),0 4px 12px rgba(0,0,0,0.85);margin-bottom:-0.16em;">${esc(l1)}</div>` : ''}
                <div class="k-c5a-3d-orange" style="font-family:'Montserrat','Noto Sans Telugu',sans-serif;font-weight:800;font-size:${s2};letter-spacing:-0.04em;color:#FF981A;text-shadow:0 4px 12px rgba(0,0,0,0.9);margin-left:0.18em;">${esc(l2)}</div>
                ${l3 ? `<div class="k-c5a-3d-white" style="font-family:'Montserrat','Noto Sans Telugu',sans-serif;font-weight:800;font-size:${s3};letter-spacing:-0.04em;color:#FFFFFF;text-shadow:0 4px 12px rgba(0,0,0,0.9);margin-left:1.35em;margin-top:-0.08em;">${esc(l3)}</div>` : ''}
              </div>
            `;
          }
        },
        {
          id: 'clip6a_periwinkle_glow_stack',
          clipRef: 'Clip 6A · VID_215657',
          name: 'Periwinkle Glow Stack',
          category: 'neon',
          l1: 'all done',
          l2: 'automatically',
          l3: '',
          fonts: 'Poppins Bold + ExtraBold',
          colors: '#FFFFFF Crisp + #85A5FF Periwinkle Cobalt Glow',
          motion: 'Clean Rise + Focus-Pull Periwinkle Neon Bloom',
          baseDur: 2.5,
          schema: {
            line1: { font: 'Poppins', weight: 700, color: '#FFFFFF' },
            line2: { font: 'Poppins', weight: 800, color: '#85A5FF', glow: '0 0 18px rgba(79,110,255,0.95)' },
            motion: 'periwinkle_focus_bloom'
          },
          render(l1, l2, l3, big) {
            const s1 = big ? '24px' : '14px';
            const s2 = big ? '38px' : '22px';
            return `
              <div class="inline-flex flex-col items-center justify-center text-center select-none leading-[0.95] px-2">
                ${l1 ? `<div class="k-c6a-top" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${s1};letter-spacing:-0.01em;color:#FFFFFF;text-shadow:0 3px 10px rgba(0,0,0,0.95);">${esc(l1)}</div>` : ''}
                <div class="k-c6a-blue" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:800;font-size:${s2};letter-spacing:-0.025em;color:#85A5FF;margin-top:-0.08em;text-shadow:0 0 12px rgba(91,127,255,0.95),0 0 28px rgba(66,99,255,0.78),0 4px 12px rgba(0,0,0,0.9);">${esc(l2)}</div>
              </div>
            `;
          }
        },
        {
          id: 'clip6b_tri_layer_blue_sandwich',
          clipRef: 'Clip 6B · VID_215657',
          name: 'Tri-Layer Blue Sandwich',
          category: 'neon',
          l1: 'zooms',
          l2: 'Captions',
          l3: 'background',
          fonts: 'Poppins Bold + ExtraBold 3-Line Stack',
          colors: '#FFFFFF Top/Bottom + #85A5FF Glowing Center',
          motion: 'Staggered 3-Layer Pop with Center Electric Blue Aura',
          baseDur: 2.6,
          schema: {
            line1: { font: 'Poppins', weight: 700, color: '#FFFFFF' },
            line2: { font: 'Poppins', weight: 800, color: '#85A5FF', glow: '0 0 20px rgba(79,110,255,0.98)' },
            line3: { font: 'Poppins', weight: 700, color: '#FFFFFF' },
            motion: 'tri_layer_blue_sandwich'
          },
          render(l1, l2, l3, big) {
            const s1 = big ? '24px' : '14px';
            const s2 = big ? '44px' : '26px';
            const s3 = big ? '20px' : '12px';
            return `
              <div class="inline-flex flex-col items-center justify-center text-center select-none leading-[0.88] px-2">
                ${l1 ? `<div class="k-c6a-top" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${s1};letter-spacing:-0.01em;color:#FFFFFF;text-shadow:0 3px 10px rgba(0,0,0,0.95);">${esc(l1)}</div>` : ''}
                <div class="k-c6a-blue" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:800;font-size:${s2};letter-spacing:-0.025em;color:#85A5FF;margin-top:-0.06em;margin-bottom:-0.06em;text-shadow:0 0 14px rgba(82,113,255,0.98),0 0 32px rgba(59,91,255,0.8),0 4px 12px rgba(0,0,0,0.95);">${esc(l2)}</div>
                ${l3 ? `<div class="k-c6b-bot" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${s3};letter-spacing:-0.01em;color:#FFFFFF;text-shadow:0 3px 10px rgba(0,0,0,0.95);">${esc(l3)}</div>` : ''}
              </div>
            `;
          }
        },
        {
          id: 'clip7_condensed_slam_sequence',
          clipRef: 'Clip 7 · VID_215452',
          name: 'Condensed Slam Sequence',
          category: 'impact',
          l1: 'STOP / using',
          l2: 'for / LOGO',
          l3: 'design / inspiration',
          fonts: 'Anton Ultra-Condensed + Poppins Bold',
          colors: '#FFFFFF Pure High-Contrast White',
          motion: '2-Beat Sequence: Tall Slam + Sub → Side-Tuck Condensed Stack',
          baseDur: 4.0,
          schema: {
            beat1: { hero: 'Anton uppercase', sub: 'Poppins 700 left-tucked' },
            beat2: { prefix: 'Poppins 700 side-tucked', hero: 'Anton uppercase', subLines: 'Poppins 700 stacked' },
            motion: 'condensed_2beat_sequence'
          },
          render(l1, l2, l3, big) {
            const b1 = (l1 || 'STOP / using').split('/').map(x => x.trim());
            const b2 = (l2 || 'for / LOGO').split('/').map(x => x.trim());
            const subs = (l3 || 'design / inspiration').split('/').map(x => x.trim()).filter(Boolean);
            const hSize = big ? '58px' : '36px';
            const sSize = big ? '24px' : '14px';
            return `
              <div class="relative inline-grid place-items-center select-none px-2">
                <!-- Beat 1: STOP / using -->
                <div class="col-start-1 row-start-1 inline-flex flex-col items-start justify-center leading-[0.82]">
                  <div class="k-c7s-b1" style="font-family:'Anton','Oswald','Noto Sans Telugu',sans-serif;font-weight:400;text-transform:uppercase;font-size:${hSize};letter-spacing:0.01em;color:#FFFFFF;text-shadow:0 6px 16px rgba(0,0,0,0.92);">${esc(b1[0] || 'STOP')}</div>
                  ${b1[1] ? `<div class="k-c7s-b1-sub" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${sSize};letter-spacing:-0.02em;color:#FFFFFF;margin-top:-0.06em;text-shadow:0 3px 10px rgba(0,0,0,0.95);">${esc(b1[1])}</div>` : ''}
                </div>
                <!-- Beat 2: for LOGO / design / inspiration -->
                <div class="k-c7s-b2 col-start-1 row-start-1 inline-flex flex-col items-start justify-center leading-[0.84]">
                  <div class="flex items-start gap-1">
                    ${b2[0] ? `<span class="k-c7s-b2-w1" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${sSize};color:#FFFFFF;margin-top:${big ? '4px' : '2px'};text-shadow:0 3px 10px rgba(0,0,0,0.95);">${esc(b2[0])}</span>` : ''}
                    <span class="k-c7s-b2-w2" style="font-family:'Anton','Oswald','Noto Sans Telugu',sans-serif;font-weight:400;text-transform:uppercase;font-size:${hSize};letter-spacing:0.01em;color:#FFFFFF;text-shadow:0 6px 16px rgba(0,0,0,0.92);">${esc(b2[1] || b2[0] || 'LOGO')}</span>
                  </div>
                  ${subs[0] ? `<div class="k-c7s-b2-w3" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${sSize};letter-spacing:-0.02em;color:#FFFFFF;margin-top:-0.04em;margin-left:${big ? '14px' : '8px'};text-shadow:0 3px 10px rgba(0,0,0,0.95);">${esc(subs[0])}</div>` : ''}
                  ${subs[1] ? `<div class="k-c7s-b2-w4" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${sSize};letter-spacing:-0.02em;color:#FFFFFF;margin-top:0.06em;margin-left:${big ? '14px' : '8px'};text-shadow:0 3px 10px rgba(0,0,0,0.95);">${esc(subs[1])}</div>` : ''}
                </div>
              </div>
            `;
          }
        },
        {
          id: 'clip8_violet_type_script',
          clipRef: 'Clip 8 · VID_215412',
          name: 'Violet Type & Script',
          category: 'script',
          l1: 'Premium',
          l2: 'Captions',
          l3: '',
          fonts: 'Poppins Bold + Allura Airy Script',
          colors: '#A77BFF Electric Violet Glow + #FFFFFF Thin Script',
          motion: 'Letter-by-Letter Violet Typewriter → Overlapping White Script Sweep',
          baseDur: 2.6,
          schema: {
            line1: { font: 'Poppins', weight: 700, color: '#A77BFF', glow: '0 0 18px rgba(139,92,246,0.95)', typewriter: true },
            line2: { font: 'Allura', color: '#FFFFFF', overlapBottomRight: true },
            motion: 'violet_typewriter_script_overlay'
          },
          render(l1, l2, l3, big) {
            const s1 = big ? '46px' : '28px';
            const s2 = big ? '38px' : '23px';
            return `
              <div class="inline-flex flex-col items-start justify-center select-none leading-none px-3">
                <div class="k-c8-type-exact" style="font-family:'Poppins','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${s1};letter-spacing:-0.02em;color:#A77BFF;text-shadow:0 0 14px rgba(139,92,246,0.98),0 0 32px rgba(124,58,237,0.82),0 4px 12px rgba(0,0,0,0.9);">${esc(l1)}</div>
                ${l2 ? `<div class="k-c8-script-exact" style="margin-top:-0.42em;margin-left:2.05em;font-family:'Allura','Great Vibes','Sacramento','Noto Sans Telugu',cursive;font-weight:400;font-size:${s2};color:#FFFFFF;text-shadow:0 0 10px rgba(255,255,255,0.7),0 2px 8px rgba(0,0,0,0.92);position:relative;z-index:2;">${esc(l2)}</div>` : ''}
              </div>
            `;
          }
        },
        {
          id: 'ac_beast_vermilion_red',
          clipRef: 'AutoCap · Popular',
          name: 'Beast Vermilion Red',
          category: 'script',
          l1: 'stop scrolling',
          l2: 'Beast',
          l3: 'right now',
          fonts: 'Inter Tight + Dancing Script Bold',
          colors: '#FFFFFF Soft Glow + #EA4E33 Vermilion Red',
          motion: 'Focus-Pull 3-Tier Diagonal Build + Vermilion Glow',
          baseDur: 2.6,
          schema: {
            line1: { font: 'Inter Tight', weight: 400, color: '#FFFFFF', dxEm: -3.3, dyEm: -0.7 },
            line2: { font: 'Dancing Script', weight: 700, color: '#EA4E33', glow: '#EA4E33', sizeScale: 2.0 },
            line3: { font: 'Inter Tight', weight: 400, color: '#FFFFFF', dxEm: 2.5, dyEm: 1.0 },
            motion: 'focus_build_vermilion'
          },
          render(l1, l2, l3, big) {
            const s1 = big ? '18px' : '11px';
            const s2 = big ? '54px' : '34px';
            const s3 = big ? '18px' : '11px';
            return `
              <div class="relative inline-flex flex-col items-center justify-center select-none leading-none px-3">
                ${l1 ? `<div class="k-ac-focus" style="font-family:'Inter Tight','Noto Sans Telugu',sans-serif;font-weight:400;text-transform:lowercase;font-size:${s1};letter-spacing:-0.05em;color:#FFFFFF;text-shadow:0 0 12px rgba(255,255,255,0.55);align-self:flex-start;margin-bottom:-0.28em;">${esc(l1)}</div>` : ''}
                <div class="k-ac-focus-delay" style="font-family:'Dancing Script','Noto Sans Telugu',cursive;font-weight:700;font-size:${s2};color:#EA4E33;text-shadow:0 0 16px rgba(234,78,51,0.95),0 0 36px rgba(234,78,51,0.7),0 4px 12px rgba(0,0,0,0.9);padding:0 6px;">${esc(l2)}</div>
                ${l3 ? `<div class="k-ac-focus-late" style="font-family:'Inter Tight','Noto Sans Telugu',sans-serif;font-weight:400;text-transform:lowercase;font-size:${s3};letter-spacing:-0.05em;color:#FFFFFF;text-shadow:0 0 12px rgba(255,255,255,0.55);align-self:flex-end;margin-top:-0.22em;">${esc(l3)}</div>` : ''}
              </div>
            `;
          }
        },
        {
          id: 'ac_purple_glow',
          clipRef: 'AutoCap · Neon',
          name: 'Purple Glow',
          category: 'neon',
          l1: 'make every',
          l2: 'PURPLE GLOW',
          l3: 'stand out',
          fonts: 'Inter Regular + Bowlby One SC',
          colors: '#FFFFFF Clean + #BB00FF Electric Purple Neon',
          motion: 'Pop-In 3-Line Stack with Heavy Neon Purple Bloom',
          baseDur: 2.5,
          schema: {
            line1: { font: 'Inter', weight: 400, color: '#FFFFFF', sizeScale: 0.4 },
            line2: { font: 'Bowlby One SC', weight: 400, uppercase: true, color: '#BB00FF', glow: '#BB00FF' },
            line3: { font: 'Inter', weight: 400, color: '#FFFFFF', sizeScale: 0.4 },
            motion: 'pop_purple_glow'
          },
          render(l1, l2, l3, big) {
            const s1 = big ? '15px' : '10px';
            const s2 = big ? '34px' : '20px';
            const s3 = big ? '15px' : '10px';
            return `
              <div class="inline-flex flex-col items-center justify-center text-center select-none leading-[0.9] px-2">
                ${l1 ? `<div class="k-ac-focus" style="font-family:'Inter','Noto Sans Telugu',sans-serif;font-weight:400;font-size:${s1};color:#FFFFFF;text-shadow:0 2px 8px rgba(0,0,0,0.9);margin-bottom:2px;">${esc(l1)}</div>` : ''}
                <div class="k-ac-pop" style="font-family:'Bowlby One SC','Anton','Noto Sans Telugu',sans-serif;font-weight:400;text-transform:uppercase;font-size:${s2};letter-spacing:-0.03em;color:#BB00FF;text-shadow:0 0 14px rgba(187,0,255,0.98),0 0 32px rgba(187,0,255,0.75),0 4px 12px rgba(0,0,0,0.9);">${esc(l2)}</div>
                ${l3 ? `<div class="k-ac-focus-late" style="font-family:'Inter','Noto Sans Telugu',sans-serif;font-weight:400;font-size:${s3};color:#FFFFFF;text-shadow:0 2px 8px rgba(0,0,0,0.9);margin-top:-2px;">${esc(l3)}</div>` : ''}
              </div>
            `;
          }
        },
        {
          id: 'ac_yellow_glow_bg',
          clipRef: 'AutoCap · Glow Pill',
          name: 'Yellow Glow BG',
          category: 'neon',
          l1: 'every word',
          l2: 'Matters',
          l3: '',
          fonts: 'Cookie Cursive Script',
          colors: '#FFFFFF + #FBFF00 Neon Yellow on Dark Translucent Pill',
          motion: 'Focus-Build Cursive Words Inside Soft Dark Box',
          baseDur: 2.5,
          schema: {
            font: 'Cookie',
            fill: '#FFFFFF',
            emphasisFill: '#FBFF00',
            emphasisGlow: '#FBFF00',
            lineBox: 'rgba(0,0,0,0.55)',
            lineBoxRadius: '0.3em',
            motion: 'focus_yellow_glow_bg'
          },
          render(l1, l2, l3, big) {
            const s = big ? '38px' : '24px';
            return `
              <div class="inline-flex items-center justify-center select-none px-2">
                <div style="background:rgba(0,0,0,0.58);border:1px solid rgba(255,255,255,0.08);border-radius:0.3em;padding:0.14em 0.45em;font-family:'Cookie','Noto Sans Telugu',cursive;font-weight:500;font-size:${s};letter-spacing:-0.03em;line-height:1.05;display:inline-flex;align-items:baseline;gap:0.22em;">
                  ${l1 ? `<span class="k-ac-focus" style="color:#FFFFFF;text-shadow:2px 2px 5px rgba(0,0,0,0.85);">${esc(l1)}</span>` : ''}
                  <span class="k-ac-focus-delay" style="color:#FBFF00;text-transform:capitalize;text-shadow:0 0 14px rgba(251,255,0,0.95),0 0 28px rgba(251,255,0,0.7),2px 2px 5px rgba(0,0,0,0.85);">${esc(l2)}</span>
                </div>
              </div>
            `;
          }
        },
        {
          id: 'ac_auto_cap_2_red',
          clipRef: 'AutoCap · Trending',
          name: 'Auto Cap 2 Red',
          category: 'editorial',
          l1: 'this is',
          l2: 'trending',
          l3: 'today',
          fonts: 'Inter Tight Bold + Playfair Display Bold Italic',
          colors: '#FFFFFF Lowercase + #FA232D Crimson Red Italic',
          motion: 'Inline Focus-Pull Build with Red Serif Emphasis',
          baseDur: 2.4,
          schema: {
            base: { font: 'Inter Tight', weight: 700, color: '#FFFFFF', textCase: 'lower' },
            emphasis: { font: 'Playfair Display', weight: 700, italic: true, color: '#FA232D' },
            motion: 'inline_focus_red_serif'
          },
          render(l1, l2, l3, big) {
            const s = big ? '32px' : '19px';
            return `
              <div class="inline-flex flex-wrap items-baseline justify-center gap-1.5 select-none leading-tight px-2" style="text-transform:lowercase;">
                ${l1 ? `<span class="k-ac-focus" style="font-family:'Inter Tight','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${s};letter-spacing:-0.05em;color:#FFFFFF;text-shadow:0 2px 3px rgba(0,0,0,0.65);">${esc(l1)}</span>` : ''}
                <span class="k-ac-focus-delay" style="font-family:'Playfair Display','Noto Sans Telugu',serif;font-weight:700;font-style:italic;font-size:${s};color:#FA232D;text-shadow:0 2px 6px rgba(0,0,0,0.65);">${esc(l2)}</span>
                ${l3 ? `<span class="k-ac-focus-late" style="font-family:'Inter Tight','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${s};letter-spacing:-0.05em;color:#FFFFFF;text-shadow:0 2px 3px rgba(0,0,0,0.65);">${esc(l3)}</span>` : ''}
              </div>
            `;
          }
        },
        {
          id: 'ac_blockbuster',
          clipRef: 'AutoCap · Popular',
          name: 'Blockbuster',
          category: 'impact',
          l1: 'BLOCKBUSTER',
          l2: 'cinema',
          l3: '',
          fonts: 'Montserrat Black + Alex Brush Cursive',
          colors: '#D72828 Crimson Red Glow + #FFFFFF Cursive',
          motion: 'Slide-Up Red Hero + Slide-Left White Script Overlay',
          baseDur: 2.5,
          schema: {
            line1: { font: 'Montserrat', weight: 900, uppercase: true, color: '#D72828', glow: '#9D0C0C', enter: 'slideup' },
            line2: { font: 'Alex Brush', italic: true, color: '#FFFFFF', sizeScale: 0.6, enter: 'slideleft' },
            motion: 'slideup_red_slideleft_script'
          },
          render(l1, l2, l3, big) {
            const s1 = big ? '38px' : '22px';
            const s2 = big ? '30px' : '19px';
            return `
              <div class="inline-flex flex-col items-center justify-center text-center select-none leading-[0.85] px-2">
                <div class="k-ac-slide-up" style="font-family:'Montserrat','Noto Sans Telugu',sans-serif;font-weight:900;text-transform:uppercase;font-size:${s1};letter-spacing:-0.02em;color:#D72828;text-shadow:0 0 16px rgba(157,12,12,0.95),0 0 32px rgba(215,40,40,0.6),0 4px 20px rgba(0,0,0,0.75);">${esc(l1)}</div>
                ${l2 ? `<div class="k-ac-slide-left" style="font-family:'Alex Brush','Great Vibes','Noto Sans Telugu',cursive;font-style:italic;font-size:${s2};color:#FFFFFF;margin-top:-0.25em;text-shadow:0 3px 12px rgba(0,0,0,0.92);">${esc(l2)}</div>` : ''}
              </div>
            `;
          }
        },
        {
          id: 'ac_rose_love',
          clipRef: 'AutoCap · Romantic',
          name: 'Rose Love',
          category: 'script',
          l1: 'Rose',
          l2: 'falls in',
          l3: 'LOVE',
          fonts: 'Great Vibes + Caveat + DM Serif Display',
          colors: '#FF0095 Hot Rose Pink + #FFFFFF + #FFCD61 Gold',
          motion: 'Focus Rose Pink → Slide-Left Script → Slide-Right Gold Serif',
          baseDur: 2.6,
          schema: {
            line1: { font: 'Great Vibes', color: '#FF0095', glow: 'rgba(255,0,149,0.75)', enter: 'focus' },
            line2: { font: 'Caveat', color: '#FFFFFF', textCase: 'lower', enter: 'slideleft' },
            line3: { font: 'DM Serif Display', color: '#FFCD61', enter: 'slideright' },
            motion: 'rose_love_3tier_build'
          },
          render(l1, l2, l3, big) {
            const s1 = big ? '44px' : '27px';
            const s2 = big ? '24px' : '15px';
            const s3 = big ? '34px' : '21px';
            return `
              <div class="inline-flex flex-col items-center justify-center select-none leading-[0.86] px-3">
                ${l1 ? `<div class="k-ac-focus" style="font-family:'Great Vibes','Dancing Script','Noto Sans Telugu',cursive;font-size:${s1};letter-spacing:0.06em;color:#FF0095;text-shadow:0 0 18px rgba(255,0,149,0.92),0 3px 32px rgba(255,0,149,0.58);align-self:flex-start;margin-bottom:-0.15em;">${esc(l1)}</div>` : ''}
                ${l2 ? `<div class="k-ac-slide-left" style="font-family:'Caveat','Noto Sans Telugu',cursive;font-weight:500;text-transform:lowercase;font-size:${s2};color:#FFFFFF;text-shadow:0 2px 10px rgba(0,0,0,0.9);">${esc(l2)}</div>` : ''}
                ${l3 ? `<div class="k-ac-slide-right" style="font-family:'DM Serif Display','Playfair Display','Noto Sans Telugu',serif;font-size:${s3};color:#FFCD61;text-shadow:0 4px 14px rgba(0,0,0,0.9);align-self:flex-end;margin-top:-0.12em;">${esc(l3)}</div>` : ''}
              </div>
            `;
          }
        }
,
        {
          id: 'clip9_emerald_serif_editorial',
          clipRef: 'Clip 9 · Mint Editorial',
          name: 'Emerald Serif Editorial',
          category: 'editorial',
          l1: 'ai',
          l2: 'models',
          l3: 'emunnayo',
          fonts: 'Inter Bold/Italic + Playfair Display Bold Italic',
          colors: '#F5F7FA Crisp White + #10B981 Emerald Serif (No BG)',
          motion: 'Soft Word-by-Word Blur-to-Sharp Editorial Build',
          baseDur: 2.7,
          schema: {
            line1: { font: 'Inter', weight: 700, color: '#F5F7FA' },
            emphasis: { font: 'Playfair Display', weight: 700, italic: true, color: '#10B981' },
            line2: { font: 'Inter', weight: 400, italic: true, color: '#F5F7FA' },
            motion: 'soft_blur_word_build'
          },
          render(l1, l2, l3, big) {
            const s1 = big ? '36px' : '21px';
            const s2 = big ? '38px' : '22px';
            const s3 = big ? '32px' : '19px';
            return `
              <div class="inline-flex flex-col items-center justify-center text-center select-none leading-[1.08] px-2">
                <div class="flex items-baseline justify-center gap-1.5">
                  ${l1 ? `<span class="k-em-w1" style="font-family:'Inter','Noto Sans Telugu',sans-serif;font-weight:700;font-size:${s1};letter-spacing:-0.025em;color:#F5F7FA;text-shadow:0 3px 12px rgba(0,0,0,0.85);">${esc(l1)}</span>` : ''}
                  <span class="k-em-w2" style="font-family:'Playfair Display','Noto Sans Telugu',serif;font-weight:700;font-style:italic;font-size:${s2};letter-spacing:-0.015em;color:#10B981;text-shadow:0 3px 12px rgba(0,0,0,0.85);">${esc(l2)}</span>
                </div>
                ${l3 ? `<div class="k-em-w3" style="font-family:'Inter','Noto Sans Telugu',sans-serif;font-weight:400;font-style:italic;font-size:${s3};letter-spacing:-0.02em;color:#F5F7FA;text-shadow:0 3px 12px rgba(0,0,0,0.85);margin-top:1px;">${esc(l3)}</div>` : ''}
              </div>
            `;
          }
        }
];

  const BY_ID = new Map(TEMPLATES.map(t => [t.id, t]));
  const STYLE_TEXT = ".sparkle-star {\n      position: absolute;\n      pointer-events: none;\n      filter: drop-shadow(0 0 5px #FFFFFF) drop-shadow(0 0 10px rgba(255,255,255,0.7));\n      animation: sparkleTwinkle var(--dur, 2.8s) ease-in-out infinite;\n    }\n.k-c1-top { animation: c1Top var(--dur, 2.8s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c1-script { animation: c1Script var(--dur, 2.8s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c2-top { animation: c2Top var(--dur, 3.0s) ease-out infinite; }\n.k-c2-gold { animation: c2Gold var(--dur, 3.0s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c2-eff { animation: c2Effect var(--dur, 3.0s) ease-out infinite; }\n.k-c3-stack { animation: c3Stack var(--dur, 2.7s) cubic-bezier(0.34, 1.56, 0.64, 1) infinite; }\n.k-c3-cursive { animation: c3Cursive var(--dur, 2.7s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c4-1 { animation: c4Drop1 var(--dur, 2.4s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c4-2 { animation: c4Drop2 var(--dur, 2.4s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c6a-top  { animation: c6aTop  var(--dur, 2.5s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c6a-blue { animation: c6aBlue var(--dur, 2.5s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c6b-bot  { animation: c6bBot  var(--dur, 2.6s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c8-type-exact   { animation: c8TypeExact   var(--dur, 2.6s) steps(14, end) infinite; }\n.k-c8-script-exact { animation: c8ScriptExact var(--dur, 2.6s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-ac-focus       { animation: acFocus      var(--dur, 2.6s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-ac-focus-delay { animation: acFocusDelay var(--dur, 2.6s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-ac-focus-late  { animation: acFocusLate  var(--dur, 2.6s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-ac-pop         { animation: acPop        var(--dur, 2.5s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-ac-slide-up    { animation: acSlideUp    var(--dur, 2.5s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-ac-slide-left  { animation: acSlideLeft  var(--dur, 2.5s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-ac-slide-right { animation: acSlideRight var(--dur, 2.5s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.mint-grid-surface {\n      background-color: #EDF7F2;\n      background-image:\n        linear-gradient(to right, rgba(14, 111, 86, 0.07) 1px, transparent 1px),\n        linear-gradient(to bottom, rgba(14, 111, 86, 0.07) 1px, transparent 1px);\n      background-size: 16px 16px;\n      border-radius: 10px;\n      padding: 14px 18px;\n      box-shadow: inset 0 0 0 1px rgba(14, 111, 86, 0.12);\n    }\n.k-em-w1 { animation: emBlurIn1 var(--dur, 2.7s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-em-w2 { animation: emBlurIn2 var(--dur, 2.7s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-em-w3 { animation: emBlurIn3 var(--dur, 2.7s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c5a-3d-group  { animation: c5a3dGroup  var(--dur, 3.0s) cubic-bezier(0.22, 1, 0.36, 1) infinite; transform-style: preserve-3d; }\n.k-c5a-3d-serif  { animation: c5a3dSerif  var(--dur, 3.0s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c5a-3d-orange { animation: c5a3dOrange var(--dur, 3.0s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c5a-3d-white  { animation: c5a3dWhite  var(--dur, 3.0s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c7s-b1     { animation: c7SeqBeat1     var(--dur, 4.0s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c7s-b1-sub { animation: c7SeqBeat1Sub  var(--dur, 4.0s) ease-out infinite; }\n.k-c7s-b2     { animation: c7SeqBeat2Wrap var(--dur, 4.0s) linear infinite; }\n.k-c7s-b2-w1  { animation: c7SeqB2W1      var(--dur, 4.0s) ease-out infinite; }\n.k-c7s-b2-w2  { animation: c7SeqB2W2      var(--dur, 4.0s) cubic-bezier(0.22, 1, 0.36, 1) infinite; }\n.k-c7s-b2-w3  { animation: c7SeqB2W3      var(--dur, 4.0s) ease-out infinite; }\n.k-c7s-b2-w4  { animation: c7SeqB2W4      var(--dur, 4.0s) ease-out infinite; }\n@keyframes sparkleTwinkle {\n      0%, 55% { opacity: 1; transform: scale(1) rotate(0deg); }\n      72% { opacity: 0.15; transform: scale(0.45) rotate(35deg); }\n      88%, 100% { opacity: 1; transform: scale(1.1) rotate(0deg); }\n    }\n@keyframes c1Top {\n      0%, 56% { opacity: 0.92; filter: blur(0px); transform: scale(1); }\n      68% { opacity: 0.25; filter: blur(8px); transform: scale(0.92); }\n      82%, 100% { opacity: 0.92; filter: blur(0px); transform: scale(1); }\n    }\n@keyframes c1Script {\n      0%, 56% { opacity: 1; filter: blur(0px); transform: scale(1); }\n      72% { opacity: 0.15; filter: blur(7px); transform: scale(0.90) translateY(5px); }\n      88%, 100% { opacity: 1; filter: blur(0px); transform: scale(1); }\n    }\n@keyframes c2Top {\n      0%, 52% { opacity: 1; filter: blur(0px); transform: translateY(0); }\n      66% { opacity: 0.15; filter: blur(6px); transform: translateY(4px); }\n      80%, 100% { opacity: 1; filter: blur(0px); transform: translateY(0); }\n    }\n@keyframes c2Gold {\n      0%, 52% { opacity: 1; filter: blur(0px) drop-shadow(0 0 12px rgba(245,158,11,0.75)); transform: scale(1); }\n      70% { opacity: 0.12; filter: blur(7px); transform: scale(0.92); }\n      86%, 100% { opacity: 1; filter: blur(0px) drop-shadow(0 0 12px rgba(245,158,11,0.75)); transform: scale(1); }\n    }\n@keyframes c2Effect {\n      0%, 62% { opacity: 1; transform: translateY(0); }\n      76% { opacity: 0.18; transform: translateY(6px); }\n      90%, 100% { opacity: 1; transform: translateY(0); }\n    }\n@keyframes c3Stack {\n      0%, 54% { opacity: 1; filter: blur(0); transform: translateY(0) scale(1); }\n      68% { opacity: 0.15; filter: blur(5px); transform: translateY(8px) scale(0.94); }\n      82% { opacity: 1; filter: blur(0); transform: translateY(-2px) scale(1.03); }\n      90%, 100% { opacity: 1; filter: blur(0); transform: translateY(0) scale(1); }\n    }\n@keyframes c3Cursive {\n      0%, 54% { opacity: 1; clip-path: inset(0 0 0 0); transform: translateY(0); }\n      72% { opacity: 0.2; clip-path: inset(0 75% 0 0); transform: translateY(5px); }\n      90%, 100% { opacity: 1; clip-path: inset(0 0 0 0); transform: translateY(0); }\n    }\n@keyframes c4Drop1 {\n      0%, 58% { opacity: 1; transform: translateY(0); }\n      70% { opacity: 0.15; transform: translateY(10px); }\n      82%, 100% { opacity: 1; transform: translateY(0); }\n    }\n@keyframes c4Drop2 {\n      0%, 58% { opacity: 1; transform: translateY(0); }\n      76% { opacity: 0.1; transform: translateY(12px); }\n      88%, 100% { opacity: 1; transform: translateY(0); }\n    }\n@keyframes c6aTop {\n      0%, 4%   { opacity: 0; transform: translateY(8px); filter: blur(3px); }\n      16%, 85% { opacity: 1; transform: translateY(0); filter: blur(0); }\n      95%, 100%{ opacity: 0; transform: translateY(-4px); }\n    }\n@keyframes c6aBlue {\n      0%, 10%  { opacity: 0; transform: scale(0.86) translateY(10px); filter: blur(7px); }\n      22%      { opacity: 1; transform: scale(1.04) translateY(0); filter: blur(0); }\n      28%, 85% { opacity: 1; transform: scale(1) translateY(0); filter: blur(0); }\n      95%, 100%{ opacity: 0; transform: scale(0.96); filter: blur(3px); }\n    }\n@keyframes c6bBot {\n      0%, 22%  { opacity: 0; transform: translateY(-6px); filter: blur(3px); }\n      34%, 85% { opacity: 1; transform: translateY(0); filter: blur(0); }\n      95%, 100%{ opacity: 0; transform: translateY(4px); }\n    }\n@keyframes c8TypeExact {\n      0%, 4%   { clip-path: inset(-30% 100% -30% -15%); opacity: 0.9; }\n      38%, 85% { clip-path: inset(-30% -15% -30% -15%); opacity: 1; }\n      96%, 100%{ clip-path: inset(-30% -15% -30% -15%); opacity: 0; }\n    }\n@keyframes c8ScriptExact {\n      0%, 32%  { clip-path: inset(-25% 100% -25% -15%); opacity: 0; transform: translateY(4px); }\n      36%      { opacity: 1; }\n      58%, 85% { clip-path: inset(-25% -20% -25% -15%); opacity: 1; transform: translateY(0); }\n      96%, 100%{ clip-path: inset(-25% -20% -25% -15%); opacity: 0; transform: translateY(0); }\n    }\n@keyframes acFocus {\n      0%, 4%   { opacity: 0; transform: scale(1.08); filter: blur(7px); }\n      20%, 84% { opacity: 1; transform: scale(1); filter: blur(0); }\n      95%, 100%{ opacity: 0; transform: scale(0.97); filter: blur(3px); }\n    }\n@keyframes acFocusDelay {\n      0%, 16%  { opacity: 0; transform: scale(1.1); filter: blur(8px); }\n      32%, 84% { opacity: 1; transform: scale(1); filter: blur(0); }\n      95%, 100%{ opacity: 0; transform: scale(0.97); filter: blur(3px); }\n    }\n@keyframes acFocusLate {\n      0%, 28%  { opacity: 0; transform: scale(1.06); filter: blur(6px); }\n      44%, 84% { opacity: 1; transform: scale(1); filter: blur(0); }\n      95%, 100%{ opacity: 0; transform: scale(0.97); filter: blur(2px); }\n    }\n@keyframes acPop {\n      0%, 10%  { opacity: 0; transform: scale(0.72); }\n      24%      { opacity: 1; transform: scale(1.08); }\n      32%, 85% { opacity: 1; transform: scale(1); }\n      95%, 100%{ opacity: 0; transform: scale(0.94); }\n    }\n@keyframes acSlideUp {\n      0%, 5%   { opacity: 0; transform: translateY(18px); }\n      22%, 85% { opacity: 1; transform: translateY(0); }\n      95%, 100%{ opacity: 0; transform: translateY(-6px); }\n    }\n@keyframes acSlideLeft {\n      0%, 20%  { opacity: 0; transform: translateX(22px); }\n      38%, 85% { opacity: 1; transform: translateX(0); }\n      95%, 100%{ opacity: 0; transform: translateX(-8px); }\n    }\n@keyframes acSlideRight {\n      0%, 30%  { opacity: 0; transform: translateX(-22px); }\n      48%, 85% { opacity: 1; transform: translateX(0); }\n      95%, 100%{ opacity: 0; transform: translateX(8px); }\n    }\n@keyframes emBlurIn1 {\n      0%, 4%   { opacity: 0; transform: translateY(5px); filter: blur(5px); }\n      18%, 85% { opacity: 1; transform: translateY(0); filter: blur(0); }\n      95%, 100%{ opacity: 0; transform: translateY(-2px); filter: blur(3px); }\n    }\n@keyframes emBlurIn2 {\n      0%, 16%  { opacity: 0; transform: translateY(5px); filter: blur(6px); }\n      32%, 85% { opacity: 1; transform: translateY(0); filter: blur(0); }\n      95%, 100%{ opacity: 0; transform: translateY(-2px); filter: blur(3px); }\n    }\n@keyframes emBlurIn3 {\n      0%, 30%  { opacity: 0; transform: translateY(5px); filter: blur(5px); }\n      46%, 85% { opacity: 1; transform: translateY(0); filter: blur(0); }\n      95%, 100%{ opacity: 0; transform: translateY(-2px); filter: blur(3px); }\n    }\n@keyframes c5a3dGroup {\n      0%       { transform: perspective(520px) translateZ(120px) scale(1.22); }\n      28%      { transform: perspective(520px) translateZ(0px) scale(1.02); }\n      78%      { transform: perspective(520px) translateZ(-36px) scale(0.94); }\n      100%     { transform: perspective(520px) translateZ(-54px) scale(0.90); }\n    }\n@keyframes c5a3dSerif {\n      0%, 3%   { opacity: 0; transform: translateX(-22px) scale(1.65); filter: blur(7px); }\n      18%, 86% { opacity: 1; transform: translateX(0) scale(1); filter: blur(0); }\n      95%, 100%{ opacity: 0; transform: translateY(-6px) scale(0.92); filter: blur(3px); }\n    }\n@keyframes c5a3dOrange {\n      0%, 14%  { opacity: 0; transform: translateY(16px) scale(1.48); filter: blur(6px); }\n      28%, 86% { opacity: 1; transform: translateY(0) scale(1); filter: blur(0); }\n      95%, 100%{ opacity: 0; transform: translateY(-6px) scale(0.92); filter: blur(3px); }\n    }\n@keyframes c5a3dWhite {\n      0%, 22%  { opacity: 0; transform: translateY(18px) scale(1.42); filter: blur(5px); }\n      36%, 86% { opacity: 1; transform: translateY(0) scale(1); filter: blur(0); }\n      95%, 100%{ opacity: 0; transform: translateY(-6px) scale(0.92); filter: blur(3px); }\n    }\n@keyframes c7SeqBeat1 {\n      0%, 2%   { opacity: 0; transform: scale(1.2); filter: blur(4px); }\n      9%, 44%  { opacity: 1; transform: scale(1); filter: blur(0); }\n      48%, 100%{ opacity: 0; transform: scale(0.95); filter: blur(0); }\n    }\n@keyframes c7SeqBeat1Sub {\n      0%, 10%  { opacity: 0; transform: translateY(8px); }\n      17%, 44% { opacity: 1; transform: translateY(0); }\n      48%, 100%{ opacity: 0; transform: translateY(0); }\n    }\n@keyframes c7SeqBeat2Wrap {\n      0%, 47%  { opacity: 0; }\n      49%, 94% { opacity: 1; }\n      98%, 100%{ opacity: 0; }\n    }\n@keyframes c7SeqB2W1 {\n      0%, 48%  { opacity: 0; transform: translateX(-8px); }\n      54%, 94% { opacity: 1; transform: translateX(0); }\n      98%, 100%{ opacity: 0; }\n    }\n@keyframes c7SeqB2W2 {\n      0%, 53%  { opacity: 0; transform: scale(1.18); filter: blur(3px); }\n      60%, 94% { opacity: 1; transform: scale(1); filter: blur(0); }\n      98%, 100%{ opacity: 0; }\n    }\n@keyframes c7SeqB2W3 {\n      0%, 62%  { opacity: 0; transform: translateY(7px); }\n      68%, 94% { opacity: 1; transform: translateY(0); }\n      98%, 100%{ opacity: 0; }\n    }\n@keyframes c7SeqB2W4 {\n      0%, 69%  { opacity: 0; transform: translateY(7px); }\n      75%, 94% { opacity: 1; transform: translateY(0); }\n      98%, 100%{ opacity: 0; }\n    }\n\n.gana-exact-template-scene,.gana-exact-template-scene *{box-sizing:border-box}\n.relative{position:relative}.absolute{position:absolute}.inline-flex{display:inline-flex}.flex{display:flex}.flex-col{flex-direction:column}\n.items-center{align-items:center}.items-start{align-items:flex-start}.items-end{align-items:flex-end}.items-baseline{align-items:baseline}\n.justify-center{justify-content:center}.justify-between{justify-content:space-between}.text-center{text-align:center}.select-none{user-select:none}\n.leading-none{line-height:1}.leading-tight{line-height:1.25}.leading-\\\\[0\\\\.86\\\\]{line-height:.86}.leading-\\\\[0\\\\.84\\\\]{line-height:.84}.leading-\\\\[0\\\\.95\\\\]{line-height:.95}.leading-\\\\[0\\\\.92\\\\]{line-height:.92}.leading-\\\\[1\\\\.08\\\\]{line-height:1.08}\n.px-2{padding-left:.5rem;padding-right:.5rem}.px-3{padding-left:.75rem;padding-right:.75rem}\n.gap-1{gap:.25rem}.gap-1\\\\.5{gap:.375rem}.gap-2{gap:.5rem}\n\n.flex-wrap{flex-wrap:wrap}.inline-grid{display:inline-grid}.place-items-center{place-items:center}\n.col-start-1{grid-column-start:1}.row-start-1{grid-row-start:1}\n.leading-\\\\[0\\\\.82\\\\]{line-height:.82}.leading-\\\\[0\\\\.84\\\\]{line-height:.84}.leading-\\\\[0\\\\.85\\\\]{line-height:.85}\n.leading-\\\\[0\\\\.86\\\\]{line-height:.86}.leading-\\\\[0\\\\.88\\\\]{line-height:.88}.leading-\\\\[0\\\\.9\\\\]{line-height:.9}\n"
  const GOOGLE_FONT_URL = "https://fonts.googleapis.com/css2?family=Alex+Brush&family=Bowlby+One+SC&family=Caveat:wght@500;700&family=Cookie&family=DM+Serif+Display:ital@0;1&family=Inter+Tight:wght@400;600;700;800&family=Allura&family=Anton&family=Bebas+Neue&family=Sacramento&family=JetBrains+Mono:wght@600;700&family=Space+Grotesk:wght@700&family=Dancing+Script:wght@600;700&family=Great+Vibes&family=Inter:ital,wght@0,400;0,500;0,600;0,700;0,800;0,900;1,400;1,500;1,600&family=Montserrat:ital,wght@0,400;0,700;0,800;0,900;1,300;1,500;1,800&family=Noto+Sans+Telugu:wght@500;700;800&family=Oswald:wght@700&family=Playfair+Display:ital,wght@1,400;1,500;1,600;1,700&family=Poppins:ital,wght@0,600;0,700;0,800;1,700&display=swap";
  let styleNode = null;

  function ensureStyles() {
    if (typeof document === 'undefined') return;
    if (GOOGLE_FONT_URL && !document.querySelector('link[data-gana-exact-template-fonts]')) {
      const fontLink = document.createElement('link');
      fontLink.rel = 'stylesheet';
      fontLink.href = GOOGLE_FONT_URL;
      fontLink.setAttribute('data-gana-exact-template-fonts', 'true');
      document.head.appendChild(fontLink);
    }
    if (styleNode && styleNode.isConnected) return;
    styleNode = document.createElement('style');
    styleNode.setAttribute('data-gana-exact-template-styles', 'true');
    styleNode.textContent = STYLE_TEXT;
    document.head.appendChild(styleNode);
  }

  function resolveText(caption, scriptMode) {
    const normalizedMode = ({ en: 'english', te: 'telugu', telugu: 'telugu', english: 'english', tenglish: 'tenglish', original: 'original' })[String(scriptMode || '').toLowerCase()] || scriptMode;
    if (normalizedMode && root.transliterationEngine && typeof root.transliterationEngine.getCaptionText === 'function') {
      try { return String(root.transliterationEngine.getCaptionText(caption, normalizedMode) || caption.text || ''); } catch (_) {}
    }
    return String(caption && (caption.text || caption.transcript || caption.content) || '');
  }

  function linesFor(caption, template, scriptMode) {
    const manual = caption && (caption.templateLines || caption.exactTemplateLines);
    if (Array.isArray(manual)) return [manual[0] || '', manual[1] || '', manual[2] || ''];
    if (manual && typeof manual === 'object') return [manual.l1 || manual.line1 || '', manual.l2 || manual.line2 || '', manual.l3 || manual.line3 || ''];

    const words = resolveText(caption || {}, scriptMode).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [template.l1 || '', template.l2 || '', template.l3 || ''];
    if (words.length === 1) return ['', words[0], ''];

    let heroIndex = Number.isInteger(caption && caption.keywordIndex) ? caption.keywordIndex : -1;
    if (heroIndex < 0 && Array.isArray(caption && caption.words)) {
      heroIndex = caption.words.findIndex(w => w && (w.isKeyword === true || w.keyword === true));
    }
    if (heroIndex < 0 || heroIndex >= words.length) {
      let longest = -1;
      heroIndex = Math.floor(words.length / 2);
      words.forEach((word, index) => {
        const score = Array.from(String(word).replace(/[^\p{L}\p{N}]/gu, '')).length;
        if (score > longest) { longest = score; heroIndex = index; }
      });
    }
    return [words.slice(0, heroIndex).join(' '), words[heroIndex] || '', words.slice(heroIndex + 1).join(' ')];
  }

  function safeNum(value, fallback, min, max) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
  }

  function createMarkup(caption, options) {
    options = options || {};
    const templateId = String(caption && (caption.tplId || caption.templateId || caption.exactTemplateId) || '');
    const template = BY_ID.get(templateId);
    if (!template) return null;
    const lines = linesFor(caption || {}, template, options.scriptMode);
    return { template, lines, html: template.render(lines[0], lines[1], lines[2], true) };
  }

  function applyTimelinePhase(element, elapsedSeconds) {
    element.querySelectorAll('*').forEach(child => {
      const classNames = child.classList ? Array.from(child.classList) : [];
      const hasNativeTemplateMotion = classNames.some(name =>
        name.startsWith('k-') || name.startsWith('dm-') || name === 'sparkle-star'
      );
      if (!hasNativeTemplateMotion) return;
      const delayText = child.style.animationDelay || '0s';
      const parsed = delayText.split(',')[0].trim();
      const match = parsed.match(/^(-?[\d.]+)(ms|s)$/);
      const baseDelay = match ? Number(match[1]) * (match[2] === 'ms' ? 0.001 : 1) : 0;
      child.style.animationDelay = (baseDelay - elapsedSeconds).toFixed(4) + 's';
      child.style.animationIterationCount = '1';
      child.style.animationFillMode = 'both';
    });
  }

  const INK_BOUNDS_CACHE = new Map();

  function measureTemplateInkBounds(markup, cacheKey) {
    if (typeof document === 'undefined' || !document.body) return null;
    const fontsReady = !document.fonts || document.fonts.status === 'loaded';
    if (!fontsReady) {
      if (document.fonts?.ready && !measureTemplateInkBounds.fontReadyScheduled) {
        measureTemplateInkBounds.fontReadyScheduled = true;
        document.fonts.ready.then(() => INK_BOUNDS_CACHE.clear()).catch(() => {});
      }
      return null;
    }
    if (INK_BOUNDS_CACHE.has(cacheKey)) return INK_BOUNDS_CACHE.get(cacheKey);

    const probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:fixed!important;left:-20000px!important;top:0!important;display:inline-flex!important;width:max-content!important;height:auto!important;max-width:none!important;max-height:none!important;overflow:visible!important;visibility:hidden!important;pointer-events:none!important;contain:layout style!important;transform:none!important;';
    probe.innerHTML = markup;
    const animationReset = document.createElement('style');
    animationReset.textContent = '.gana-ink-measure-probe *{animation:none!important;transition:none!important;filter:none!important;transform:none!important;}';
    probe.classList.add('gana-ink-measure-probe');
    probe.appendChild(animationReset);
    document.body.appendChild(probe);

    try {
      const rect = probe.getBoundingClientRect();
      const canvas = document.createElement('canvas');
      const context = canvas.getContext && canvas.getContext('2d');
      let inkWidth = 0;
      let inkHeight = 0;
      if (context) {
        probe.querySelectorAll('*').forEach(element => {
          const directText = Array.from(element.childNodes || [])
            .filter(node => node.nodeType === 3)
            .map(node => node.textContent || '')
            .join(' ')
            .trim();
          if (!directText) return;
          const style = getComputedStyle(element);
          context.font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].filter(Boolean).join(' ');
          const strokeValue = parseFloat(style.webkitTextStrokeWidth || style.getPropertyValue('-webkit-text-stroke-width')) || 0;
          const shadowText = String(style.textShadow || '');
          const shadowParts = shadowText.split(',').map(part => {
            const values = part.match(/(-?[\d.]+)px\s+(-?[\d.]+)px(?:\s+([\d.]+)px)?/);
            return values ? {
              x: Number(values[1]),
              y: Number(values[2]),
              blur: Number(values[3]) || 0,
              color: part.replace(values[0], '').trim() || 'rgba(0,0,0,0)'
            } : null;
          }).filter(Boolean);
          const shadow = shadowParts.reduce((best, item) => !best || item.blur > best.blur ? item : best, null);
          const measured = root.GanaCaptionAccuracy?.measureInkBounds?.(context, directText, context.font, strokeValue, shadow);
          if (measured) {
            inkWidth = Math.max(inkWidth, measured.width);
            inkHeight = Math.max(inkHeight, measured.height);
          }
        });
      }
      // DOM layout supplies line/stack geometry; Canvas supplies actual glyph ink,
      // including overhangs and the selected text stroke.
      const bounds = {
        width: Math.max(1, rect.width, inkWidth) + 8,
        height: Math.max(1, rect.height, inkHeight) + 8
      };
      if (fontsReady) {
        INK_BOUNDS_CACHE.set(cacheKey, bounds);
        if (INK_BOUNDS_CACHE.size > 500) INK_BOUNDS_CACHE.delete(INK_BOUNDS_CACHE.keys().next().value);
      }
      return bounds;
    } finally {
      probe.remove();
    }
  }

  function opticalFitScale(caption, result, frameWidth, frameHeight) {
    const width = safeNum(frameWidth, 390, 80, 8192);
    const height = safeNum(frameHeight, 390, 80, 8192);
    const scale = safeNum(caption.templateScale || 100, 100, 35, 200) / 100;
    const cacheKey = [result.template.id, result.lines.join('\u0000'), Math.round(width), Math.round(height), scale].join('|');
    const bounds = measureTemplateInkBounds(result.html, cacheKey);
    if (!bounds || !root.GanaCaptionAccuracy?.fitScaleForBounds) return 1;
    const baseScale = height / 390 * scale;
    return root.GanaCaptionAccuracy.fitScaleForBounds(bounds, {
      maxWidth: width * 0.92 / Math.max(0.01, baseScale),
      maxHeight: height * 0.78 / Math.max(0.01, baseScale)
    });
  }

  function decorateActiveWordMarkup(markup, caption, frameState, lines) {
    const activeIndex = Number(frameState && frameState.activeWordIndex);
    const words = Array.isArray(caption && caption.words) ? caption.words : [];
    if (!Number.isInteger(activeIndex) || activeIndex < 0 || !words[activeIndex]) return markup;
    const activeWord = String(words[activeIndex].text || words[activeIndex].word || '').trim();
    if (!activeWord) return markup;

    const flattened = (Array.isArray(lines) ? lines : [])
      .join(' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const renderedTarget = flattened[activeIndex] || activeWord;
    const target = esc(renderedTarget);
    const precedingMatches = flattened.slice(0, activeIndex).filter(word => word === renderedTarget).length;
    let seenMatches = 0;
    let highlighted = false;
    const background = esc(caption.activeWordBackground || caption.highlightColor || '#F97316');
    const foreground = esc(caption.activeWordTextColor || '#090A0E');
    const scale = safeNum(frameState.wordScale, 1, 0.82, 1.12).toFixed(3);
    const replacement = '<span class="gana-active-word" data-word-index="' + activeIndex +
      '" style="background:' + background + ';color:' + foreground +
      ';border-radius:.18em;padding:0 .12em;display:inline-block;position:relative;z-index:4;' +
      'transform:scale(' + scale + ');transform-origin:center bottom;box-decoration-break:clone;">' +
      target + '</span>';

    // Only alter text nodes. This avoids matching font names or CSS attributes
    // when a spoken word happens to equal a template's style token.
    return String(markup || '').replace(/>([^<]+)</g, (whole, textNode) => {
      if (highlighted) return whole;
      const tokens = Array.from(textNode.matchAll(/\S+/g));
      for (const tokenMatch of tokens) {
        if (tokenMatch[0] !== target) continue;
        if (seenMatches++ !== precedingMatches) continue;
        const index = tokenMatch.index;
        const wrapped = textNode.slice(0, index) + replacement + textNode.slice(index + tokenMatch[0].length);
        highlighted = true;
        return '>' + wrapped + '<';
      }
      return whole;
    });
  }

  function createSceneElement(caption, options) {
    ensureStyles();
    const result = createMarkup(caption, options);
    if (!result || typeof document === 'undefined') return null;
    const frameHeight = safeNum(options && options.frameHeight, 390, 120, 8192);
    const currentTime = safeNum(options && options.currentTime, Number(caption.start || 0), 0, 86400);
    const frameTimeMs = Math.round(currentTime * 1000);
    const declarativeSpec = root.GanaRenderSpec?.getTemplateSpec?.(result.template.id);
    const frameState = root.GanaRenderSpec?.evaluateTemplateFrame?.(
      caption, declarativeSpec || result.template.schema || {}, frameTimeMs
    ) || null;
    const elapsed = Math.max(0, currentTime - Number(caption.start || 0));
    const x = safeNum(caption.x, 50, 0, 100);
    const y = safeNum(caption.y, 50, 0, 100);
    const scale = safeNum(caption.templateScale || 100, 100, 35, 200) / 100;
    const frameWidth = safeNum(options && options.frameWidth, 390, 80, 8192);
    const fitScale = opticalFitScale(caption, result, frameWidth, frameHeight);
    const wrapper = document.createElement('div');
    wrapper.className = 'gana-exact-template-scene';
    wrapper.dataset.templateId = result.template.id;
    wrapper.dataset.captionId = String(caption.id || '');
    if (frameState) {
      wrapper.dataset.currentTimeMs = String(frameState.timeMs);
      wrapper.dataset.activeWordIndex = String(frameState.activeWordIndex);
      wrapper.dataset.wordProgress = String(frameState.wordProgress);
      wrapper.dataset.maskLayer = frameState.maskLayer;
    }
    wrapper.style.cssText = `position:absolute;left:${x}%;top:${y}%;transform:translate(-50%,-50%) scale(${(frameHeight / 390 * scale * fitScale).toFixed(5)});transform-origin:center center;display:inline-flex;align-items:center;justify-content:center;max-width:96%;pointer-events:none;--dur:${result.template.baseDur || 2.6}s;--gana-word-progress:${frameState ? frameState.wordProgress : 0};--gana-word-scale:${frameState ? frameState.wordScale : 1};overflow:visible;`;
    wrapper.innerHTML = decorateActiveWordMarkup(result.html, caption, frameState, result.lines);
    applyTimelinePhase(wrapper, elapsed);
    return wrapper;
  }

  function renderCardHtml(template) {
    ensureStyles();
    const selected = template || TEMPLATES[0];
    return `<div class="gana-exact-template-card" style="position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:100%;overflow:hidden;--dur:${selected.baseDur || 2.6}s;transform:scale(.62);">${selected.render(selected.l1 || '', selected.l2 || '', selected.l3 || '', true)}</div>`;
  }

  function has(caption) {
    return Boolean(caption && BY_ID.has(String(caption.tplId || caption.templateId || caption.exactTemplateId || '')));
  }

  function serializeSvg(caption, time, width, height, options) {
    const result = createMarkup(caption, options || {});
    if (!result) return null;
    const x = safeNum(caption.x, 50, 0, 100), y = safeNum(caption.y, 50, 0, 100);
    const scale = safeNum(caption.templateScale || 100, 100, 35, 200) / 100;
    const fitScale = opticalFitScale(caption, result, width, height);
    const transformScale = height / 390 * scale * fitScale;
    const elapsed = Math.max(0, Number(time || 0) - Number(caption.start || 0));
    const declarativeSpec = root.GanaRenderSpec?.getTemplateSpec?.(result.template.id);
    const frameState = root.GanaRenderSpec?.evaluateTemplateFrame?.(
      caption, declarativeSpec || result.template.schema || {}, Math.round(Number(time || 0) * 1000)
    ) || null;
    const wordFrameAttrs = frameState
      ? ' data-current-time-ms="' + frameState.timeMs + '" data-active-word-index="' + frameState.activeWordIndex + '" data-word-progress="' + frameState.wordProgress + '" data-mask-layer="' + frameState.maskLayer + '"'
      : '';
    const activeMarkup = decorateActiveWordMarkup(result.html, caption, frameState, result.lines);
    const html = `<div xmlns="http://www.w3.org/1999/xhtml" style="position:absolute;inset:0;width:${width}px;height:${height}px;overflow:hidden;background:transparent;"><div class="gana-exact-template-scene" ${wordFrameAttrs} style="position:absolute;left:${x}%;top:${y}%;transform:translate(-50%,-50%) scale(${transformScale});transform-origin:center center;display:inline-flex;align-items:center;justify-content:center;max-width:96%;--dur:${result.template.baseDur || 2.6}s;--gana-word-progress:${frameState ? frameState.wordProgress : 0};--gana-word-scale:${frameState ? frameState.wordScale : 1};overflow:visible;">${activeMarkup}</div></div>`;
    const fontCss = GOOGLE_FONT_URL ? `@import url('${GOOGLE_FONT_URL}');` : '';
    const phaseCss = `.gana-exact-template-scene *{animation-delay:-${elapsed.toFixed(4)}s!important;animation-iteration-count:1!important;animation-fill-mode:both!important}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px;height:${height}px;position:relative;overflow:hidden;"><style><![CDATA[${fontCss}${STYLE_TEXT}${phaseCss}]]></style>${html}</div></foreignObject></svg>`;
  }

  async function drawToCanvas(ctx, caption, time, width, height, options) {
    ensureStyles();
    if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch (_) {}
    }
    const svg = serializeSvg(caption, time, width, height, options);
    if (!svg) return false;
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('Exact-template SVG renderer could not rasterize the selected template.'));
        image.src = url;
      });
      ctx.drawImage(image, 0, 0, width, height);
      return true;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  root.GanaExactTemplateLibrary = {
    version: '1.0.0',
    templates: TEMPLATES,
    getAll: () => TEMPLATES.slice(),
    getById: id => BY_ID.get(String(id || '')) || null,
    has,
    ensureStyles,
    renderCardHtml,
    createSceneElement,
    drawToCanvas,
    linesFor,
    serializeSvg
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.GanaExactTemplateLibrary;
})(typeof window !== 'undefined' ? window : globalThis);
