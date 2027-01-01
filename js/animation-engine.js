/**
 * Gana Captions Studio — Premium After Effects 100-Animation Engine (v2.0)
 *
 * Every animation (all 100 across 10 categories) is driven by genuine After Effects
 * speed-graph curves (Expo Out, Quint Out, Quart Out, Expo In-Out, Damped Snap,
 * Critically-Damped Spring) plus velocity-coupled motion blur, directional skewX
 * whip-shear, 3D perspective/Z-depth, baseline overflow mattes, specular sweeps,
 * and per-character/per-word choreography — with zero cheesy PowerPoint bounces.
 */
(function (root) {
  'use strict';

  const BLUR_PX = { none: 0, light: 4, medium: 9, heavy: 16 };

  const EASINGS_CSS = {
    'linear': 'linear',
    'ease-out': 'cubic-bezier(0.16, 1, 0.3, 1)',        // Upgraded to AE Expo Out
    'expo-out': 'cubic-bezier(0.16, 1, 0.3, 1)',        // Explosive launch, silk tail
    'quint-out': 'cubic-bezier(0.22, 1, 0.36, 1)',      // Apple Keynote / editorial glide
    'quart-out': 'cubic-bezier(0.25, 1, 0.5, 1)',       // Crisp creator snap
    'ease-in-out': 'cubic-bezier(0.83, 0, 0.17, 1)',    // AE symmetric speed-graph whip
    'expo-in-out': 'cubic-bezier(0.87, 0, 0.13, 1)',    // Hard whip-pan transition
    'damped-snap': 'cubic-bezier(0.2, 1.08, 0.32, 1)',  // Luxury 3.5% micro-settle
    'back': 'cubic-bezier(0.22, 1.18, 0.36, 1)',        // Refined AE overshoot (no cartoon flop)
    'elastic': 'cubic-bezier(0.18, 1.24, 0.32, 1)',     // Critically-damped studio spring
    'bounce': 'cubic-bezier(0.2, 1.15, 0.34, 1)'        // Weighted cinema impact settle
  };

  function evalEasing(name, t) {
    const x = Math.max(0, Math.min(1, t));
    if (x === 0) return 0;
    if (x === 1) return 1;
    if (name === 'linear') return x;
    if (name === 'quint-out') return 1 - Math.pow(1 - x, 5);
    if (name === 'quart-out') return 1 - Math.pow(1 - x, 4);
    if (name === 'expo-in-out') {
      return x < 0.5
        ? Math.pow(2, 20 * x - 10) / 2
        : (2 - Math.pow(2, -20 * x + 10)) / 2;
    }
    if (name === 'ease-in-out') {
      return x < 0.5 ? 16 * Math.pow(x, 5) : 1 - Math.pow(-2 * x + 2, 5) / 2;
    }
    if (name === 'damped-snap') {
      // Crisp 3.5% luxury micro-overshoot, silky settle
      const c1 = 0.85, c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    if (name === 'back') {
      // Controlled AE creator punch (~6.5% overshoot, zero PowerPoint wobble)
      const c1 = 1.15, c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    if (name === 'elastic') {
      // Critically-damped AE spring: 1 tight crisp rebound, instant lock
      return 1 - Math.exp(-8.2 * x) * Math.cos(x * 10.8);
    }
    if (name === 'bounce') {
      // Weighted cinema impact settle (replaces goofy bouncing ball)
      return 1 - Math.exp(-6.8 * x) * Math.cos(x * 8.6) * (1 - 0.35 * x);
    }
    // Default 'ease-out' and 'expo-out': genuine After Effects Expo Out speed graph
    return 1 - Math.pow(2, -10 * x);
  }

  const DEFAULT_PROPS = {
    direction: 'center',
    motion: 'fade',
    blur: 'none',
    easing: 'expo-out',
    durationMs: 420,
    staggerMs: 0,
    opacityFrom: 0,
    opacityTo: 100,
    scaleFrom: 100,
    scaleTo: 100,
    rotateFrom: 0,
    rotateTo: 0,
    distancePx: 36,
    invertOut: false,
    maskMode: null,
    kineticMode: null,
    glitchMode: null,
    fxMode: null,
    unit: 'block',       // 'char' | 'word' | 'block'
    masked: false,       // baseline / overflow matte clip
    skewMaxDeg: 0,       // velocity-coupled AE directional shear
    zFromPx: 0           // 3D camera Z-depth push
  };

  function a(id, num, name, category, desc, overrides, priority, meta) {
    const m = meta || {};
    return {
      id,
      num,
      name,
      category,
      desc,
      priority: Boolean(priority),
      featured: Boolean(priority || m.featured),
      creatorRef: m.creatorRef || '',
      aeTechnique: m.aeTechnique || '',
      props: Object.assign({}, DEFAULT_PROPS, overrides)
    };
  }

  const ANIMATION_CATEGORIES = [
    { id: 'priority', label: 'Priority Picks (5)' },
    { id: 'slide', label: '1. Slide & Directional' },
    { id: 'blur', label: '2. Blur & Motion' },
    { id: 'fade', label: '3. Fade & Reveal' },
    { id: 'scale', label: '4. Scale & Pop' },
    { id: 'bounce', label: '5. Spring & Impact' },
    { id: 'rotation', label: '6. Rotation & 3D' },
    { id: 'mask', label: '7. Mask & Wipe' },
    { id: 'kinetic', label: '8. Typography & Kinetic' },
    { id: 'glitch', label: '9. Glitch & Prism' },
    { id: 'cinematic', label: '10. Premium Cinematic' }
  ];

  // Exact 100 animations (10 per category) upgraded to After Effects Speed-Graph quality
  const ANIMATIONS_100 = [
    // 1. Slide & Directional (1-10)
    a('slide_left', 1, 'Slide Left', 'slide', 'High-velocity AE whip from right with shutter shear',
      { motion: 'slide', direction: 'left', distancePx: 58, durationMs: 420, easing: 'expo-out', blur: 'light', skewMaxDeg: -10, unit: 'char', staggerMs: 18 }),
    a('slide_right', 2, 'Slide Right', 'slide', 'High-velocity AE whip from left with shutter shear',
      { motion: 'slide', direction: 'right', distancePx: 58, durationMs: 420, easing: 'expo-out', blur: 'light', skewMaxDeg: 10, unit: 'char', staggerMs: 18 }),
    a('slide_up', 3, 'Slide Up', 'slide', 'Masked baseline rise — clean Iman Gadzhi editorial lift',
      { motion: 'slide', direction: 'up', distancePx: 44, durationMs: 460, easing: 'expo-out', masked: true, unit: 'char', staggerMs: 22 },
      false, { featured: true, creatorRef: 'Iman Gadzhi', aeTechnique: 'Masked Baseline · Expo Out' }),
    a('slide_down', 4, 'Slide Down', 'slide', 'Masked top-curtain drop with razor settle',
      { motion: 'slide', direction: 'down', distancePx: 44, durationMs: 460, easing: 'expo-out', masked: true, unit: 'char', staggerMs: 22 }),
    a('diagonal_up_left', 5, 'Diagonal Up Left', 'slide', 'Angled kinetic glide upward-left with subtle blur',
      { motion: 'slide', direction: 'up-left', distancePx: 48, durationMs: 440, easing: 'expo-out', blur: 'light', skewMaxDeg: -6, unit: 'char', staggerMs: 20 }),
    a('diagonal_up_right', 6, 'Diagonal Up Right', 'slide', 'Angled kinetic glide upward-right with subtle blur',
      { motion: 'slide', direction: 'up-right', distancePx: 48, durationMs: 440, easing: 'expo-out', blur: 'light', skewMaxDeg: 6, unit: 'char', staggerMs: 20 }),
    a('diagonal_down_left', 7, 'Diagonal Down Left', 'slide', 'Angled kinetic glide downward-left into lock',
      { motion: 'slide', direction: 'down-left', distancePx: 48, durationMs: 440, easing: 'expo-out', blur: 'light', skewMaxDeg: -5, unit: 'char', staggerMs: 20 }),
    a('diagonal_down_right', 8, 'Diagonal Down Right', 'slide', 'Angled kinetic glide downward-right into lock',
      { motion: 'slide', direction: 'down-right', distancePx: 48, durationMs: 440, easing: 'expo-out', blur: 'light', skewMaxDeg: 5, unit: 'char', staggerMs: 20 }),
    a('center_slide_out', 9, 'Center Slide Out', 'slide', 'Letters unfold symmetrically outward from optical center',
      { motion: 'slide', direction: 'center', scaleFrom: 84, distancePx: 28, durationMs: 500, easing: 'quint-out', blur: 'light', kineticMode: 'track_expand', unit: 'block' }),
    a('edge_slide_in', 10, 'Edge Slide In', 'slide', 'Alternating glyphs converge from opposite screen edges',
      { motion: 'slide', direction: 'edges', distancePx: 68, durationMs: 480, easing: 'expo-out', blur: 'light', unit: 'char', staggerMs: 16 }),

    // 2. Blur & Motion (11-20)
    a('blur_slide_left', 11, 'Blur Slide Left', 'blur', 'Directional shutter-blur whip from right to left',
      { motion: 'slide', direction: 'left', blur: 'medium', distancePx: 62, durationMs: 380, easing: 'expo-out', skewMaxDeg: -13, unit: 'char', staggerMs: 16 }),
    a('blur_slide_right', 12, 'Blur Slide Right', 'blur', 'Directional shutter-blur whip from left to right',
      { motion: 'slide', direction: 'right', blur: 'medium', distancePx: 62, durationMs: 380, easing: 'expo-out', skewMaxDeg: 13, unit: 'char', staggerMs: 16 }),
    a('blur_slide_up', 13, 'Blur Slide Up', 'blur', 'Signature masked upward blur-rise with razor-sharp lock',
      { motion: 'slide', direction: 'up', blur: 'medium', distancePx: 40, durationMs: 440, easing: 'expo-out', masked: true, unit: 'char', staggerMs: 22 },
      true, { featured: true, creatorRef: 'Ali Abdaal / AE Top Pick', aeTechnique: 'Priority #1 · Masked Blur Rise' }),
    a('blur_slide_down', 14, 'Blur Slide Down', 'blur', 'Masked downward blur-drop into crisp focus',
      { motion: 'slide', direction: 'down', blur: 'medium', distancePx: 40, durationMs: 440, easing: 'expo-out', masked: true, unit: 'char', staggerMs: 22 }),
    a('directional_motion_blur', 15, 'Directional Motion Blur', 'blur', '180° shutter whip-pan with aggressive skew & micro-settle',
      { motion: 'slide', direction: 'left', blur: 'heavy', distancePx: 86, durationMs: 340, easing: 'damped-snap', skewMaxDeg: -18, unit: 'block' },
      false, { featured: true, creatorRef: 'Devin Jatho / Whip Pan', aeTechnique: '180° Shutter · Skew Shear' }),
    a('zoom_blur_in', 16, 'Zoom Blur In', 'blur', '3D camera push-in through heavy optical lens blur',
      { motion: 'scale', scaleFrom: 142, blur: 'heavy', zFromPx: 140, durationMs: 460, easing: 'expo-out', unit: 'char', staggerMs: 18 },
      false, { featured: true, creatorRef: 'Samsaam / Cinema Lens', aeTechnique: '3D Z-Push · Radial Defocus' }),
    a('zoom_blur_out', 17, 'Zoom Blur Out', 'blur', 'Pull-back from deep Z-space into razor focus',
      { motion: 'scale', scaleFrom: 68, blur: 'heavy', zFromPx: -140, durationMs: 460, easing: 'expo-out', unit: 'char', staggerMs: 18 }),
    a('focus_pull_in', 18, 'Focus Pull In', 'blur', 'Anamorphic rack-focus from bokeh haze to razor crisp',
      { motion: 'fade', blur: 'heavy', scaleFrom: 108, durationMs: 620, easing: 'quint-out', kineticMode: 'track_contract', unit: 'char', staggerMs: 24 },
      false, { featured: true, creatorRef: 'Apple Keynote', aeTechnique: 'Rack Focus · Tracking Compress' }),
    a('focus_pull_out', 19, 'Focus Pull Out', 'blur', 'Smooth optical defocus fade into atmospheric bokeh',
      { motion: 'fade', blur: 'heavy', invertOut: true, scaleFrom: 109, scaleTo: 100, opacityFrom: 0, opacityTo: 100, durationMs: 560, easing: 'quint-out', unit: 'char', staggerMs: 20 }),
    a('speed_blur_reveal', 20, 'Speed Blur Reveal', 'blur', 'Ultra-fast whip-slash entry with instant optical lock',
      { motion: 'slide', direction: 'right', blur: 'heavy', distancePx: 92, durationMs: 280, easing: 'expo-out', skewMaxDeg: 18, unit: 'block' }),

    // 3. Fade & Reveal (21-30)
    a('fade_in', 21, 'Fade In', 'fade', 'Silky studio dissolve with subtle micro-lift',
      { motion: 'fade', scaleFrom: 98, durationMs: 520, easing: 'quint-out', unit: 'char', staggerMs: 20 }),
    a('fade_out', 22, 'Fade Out', 'fade', 'Clean editorial dissolve out',
      { motion: 'fade', invertOut: true, opacityFrom: 0, opacityTo: 100, scaleFrom: 96, scaleTo: 100, durationMs: 480, easing: 'quint-out', unit: 'char', staggerMs: 16 }),
    a('fade_up', 23, 'Fade Up', 'fade', 'Masked subtle upward glide — luxury UI standard',
      { motion: 'slide', direction: 'up', distancePx: 26, durationMs: 480, easing: 'expo-out', masked: true, unit: 'char', staggerMs: 20 }),
    a('fade_down', 24, 'Fade Down', 'fade', 'Masked subtle downward glide into baseline',
      { motion: 'slide', direction: 'down', distancePx: 26, durationMs: 480, easing: 'expo-out', masked: true, unit: 'char', staggerMs: 20 }),
    a('fade_left', 25, 'Fade Left', 'fade', 'Smooth horizontal editorial drift from right',
      { motion: 'slide', direction: 'left', distancePx: 28, durationMs: 460, easing: 'expo-out', unit: 'char', staggerMs: 18 }),
    a('fade_right', 26, 'Fade Right', 'fade', 'Smooth horizontal editorial drift from left',
      { motion: 'slide', direction: 'right', distancePx: 28, durationMs: 460, easing: 'expo-out', unit: 'char', staggerMs: 18 }),
    a('soft_reveal', 27, 'Soft Reveal', 'fade', 'Dreamy Gaussian mist dissolve with gentle expansion',
      { motion: 'fade', blur: 'light', scaleFrom: 94, durationMs: 600, easing: 'quint-out', unit: 'char', staggerMs: 26 }),
    a('cinematic_fade', 28, 'Cinematic Fade', 'fade', 'A24 slow-burn title dissolve with tracking settle',
      { motion: 'fade', blur: 'light', scaleFrom: 103, durationMs: 880, easing: 'quint-out', kineticMode: 'track_contract', unit: 'block' }),
    a('opacity_pulse', 29, 'Opacity Pulse', 'fade', 'Rhythmic cinema luminance breath across glyphs',
      { motion: 'fade', opacityFrom: 25, opacityTo: 100, durationMs: 760, easing: 'ease-in-out', fxMode: 'pulse', unit: 'char', staggerMs: 32 }),
    a('light_fade_reveal', 30, 'Light Fade Reveal', 'fade', 'Illuminated specular halo reveal out of darkness',
      { motion: 'fade', blur: 'light', fxMode: 'light_fade', scaleFrom: 96, durationMs: 620, easing: 'quint-out', unit: 'char', staggerMs: 22 }),

    // 4. Scale & Pop (31-40)
    a('scale_in', 31, 'Scale In', 'scale', 'Precision exponential scale-up with optical crispness',
      { motion: 'scale', scaleFrom: 74, durationMs: 380, easing: 'expo-out', blur: 'light', unit: 'char', staggerMs: 18 }),
    a('scale_out', 32, 'Scale Out', 'scale', 'Clean exponential shrink exit',
      { motion: 'scale', invertOut: true, scaleFrom: 72, scaleTo: 100, opacityFrom: 0, opacityTo: 100, durationMs: 420, easing: 'expo-out', blur: 'light', unit: 'char', staggerMs: 14 }),
    a('pop_in', 33, 'Pop In', 'scale', 'Viral creator micro-punch scale with damped settle',
      { motion: 'scale', scaleFrom: 68, easing: 'damped-snap', durationMs: 320, unit: 'char', staggerMs: 16 }),
    a('pop_out', 34, 'Pop Out', 'scale', 'Snappy reverse-punch exit',
      { motion: 'scale', invertOut: true, scaleFrom: 58, scaleTo: 100, opacityFrom: 0, opacityTo: 100, easing: 'damped-snap', durationMs: 360, unit: 'char', staggerMs: 14 }),
    a('micro_pop', 35, 'Micro Pop', 'scale', 'Ultra-tight 92%->100% luxury accent pop (zero bloat)',
      { motion: 'scale', scaleFrom: 91, easing: 'damped-snap', durationMs: 240, unit: 'char', staggerMs: 15 }),
    a('overshoot_scale', 36, 'Overshoot Scale', 'scale', 'Signature AE punch-in with tight 6% damped cinema settle',
      { motion: 'scale', scaleFrom: 66, easing: 'back', blur: 'light', durationMs: 380, unit: 'char', staggerMs: 18 },
      true, { featured: true, creatorRef: 'Devin Jatho / Alex Hormozi', aeTechnique: 'Priority #2 · Damped Overshoot' }),
    a('zoom_in', 37, 'Zoom In', 'scale', 'Deep focal expansion from vanishing point',
      { motion: 'scale', scaleFrom: 48, zFromPx: -120, blur: 'light', durationMs: 460, easing: 'expo-out', unit: 'block' }),
    a('zoom_out', 38, 'Zoom Out', 'scale', 'Heavy trailer slam-down from foreground camera',
      { motion: 'scale', scaleFrom: 152, zFromPx: 160, blur: 'medium', durationMs: 420, easing: 'expo-out', unit: 'block' }),
    a('slow_cinematic_zoom', 39, 'Slow Cinematic Zoom', 'scale', 'Continuous IMAX dolly creep across title card',
      { motion: 'scale', scaleFrom: 92, scaleTo: 107, durationMs: 960, easing: 'linear', blur: 'none', unit: 'block' }),
    a('elastic_scale', 40, 'Elastic Scale', 'scale', 'Critically-damped studio spring scale — zero floppy bounce',
      { motion: 'scale', scaleFrom: 64, easing: 'elastic', durationMs: 540, unit: 'char', staggerMs: 22 }),

    // 5. Spring & Impact (41-50) — Upgraded from cartoon bounce to AE damped springs
    a('bounce_in', 41, 'Bounce In', 'bounce', 'Weighted cinema impact scale with 1 crisp damped rebound',
      { motion: 'scale', scaleFrom: 62, easing: 'bounce', blur: 'light', durationMs: 520, unit: 'char', staggerMs: 20 }),
    a('bounce_up', 42, 'Bounce Up', 'bounce', 'Snappy upward spring launch with tight baseline lock',
      { motion: 'slide', direction: 'up', distancePx: 44, easing: 'bounce', masked: true, durationMs: 520, unit: 'char', staggerMs: 22 }),
    a('bounce_down', 43, 'Bounce Down', 'bounce', 'Weighted gravity drop with damped studio settle',
      { motion: 'slide', direction: 'down', distancePx: 48, easing: 'bounce', masked: true, durationMs: 540, unit: 'char', staggerMs: 22 }),
    a('bounce_left', 44, 'Bounce Left', 'bounce', 'Horizontal spring whip from left with shear settle',
      { motion: 'slide', direction: 'right', distancePx: 54, easing: 'bounce', skewMaxDeg: 10, durationMs: 500, unit: 'char', staggerMs: 18 }),
    a('bounce_right', 45, 'Bounce Right', 'bounce', 'Horizontal spring whip from right with shear settle',
      { motion: 'slide', direction: 'left', distancePx: 54, easing: 'bounce', skewMaxDeg: -10, durationMs: 500, unit: 'char', staggerMs: 18 }),
    a('rubber_band', 46, 'Rubber Band', 'bounce', 'Kinetic squash-and-stretch snap with high damping',
      { motion: 'scale', scaleFrom: 80, easing: 'elastic', fxMode: 'rubber', durationMs: 560, unit: 'char', staggerMs: 24 }),
    a('spring_in', 47, 'Spring In', 'bounce', 'Precision Apple-style spring rise + micro scale lock',
      { motion: 'slide', direction: 'up', distancePx: 32, scaleFrom: 86, easing: 'elastic', masked: true, durationMs: 540, unit: 'char', staggerMs: 22 },
      false, { featured: true, creatorRef: 'MotionType / Apple Spring', aeTechnique: 'Critically-Damped Spring' }),
    a('elastic_drop', 48, 'Elastic Drop', 'bounce', 'Staggered high-tension drop into razor alignment',
      { motion: 'slide', direction: 'down', distancePx: 52, easing: 'elastic', blur: 'light', durationMs: 560, unit: 'char', staggerMs: 24 }),
    a('overshoot_bounce', 49, 'Overshoot Bounce', 'bounce', 'Punchy lift-and-settle caption emphasis',
      { motion: 'scale', scaleFrom: 68, distancePx: 26, direction: 'up', easing: 'back', durationMs: 440, unit: 'char', staggerMs: 20 }),
    a('soft_spring_reveal', 50, 'Soft Spring Reveal', 'bounce', 'Subtle luxury micro-spring lift for clean reels',
      { motion: 'slide', direction: 'up', distancePx: 22, scaleFrom: 93, easing: 'damped-snap', masked: true, durationMs: 440, unit: 'char', staggerMs: 20 }),

    // 6. Rotation & 3D (51-60)
    a('rotate_in', 51, 'Rotate In', 'rotation', 'Controlled editorial tilt-in with damped lock',
      { motion: 'rotate', rotateFrom: -14, scaleFrom: 86, easing: 'damped-snap', blur: 'light', durationMs: 440, unit: 'char', staggerMs: 20 }),
    a('rotate_out', 52, 'Rotate Out', 'rotation', 'Smooth angled exit twist',
      { motion: 'rotate', invertOut: true, rotateFrom: 18, rotateTo: 0, scaleFrom: 82, scaleTo: 100, opacityFrom: 0, opacityTo: 100, easing: 'expo-out', blur: 'light', durationMs: 440, unit: 'char', staggerMs: 16 }),
    a('rotate_left', 53, 'Rotate Left', 'rotation', 'Counterclockwise kinetic swing into place',
      { motion: 'rotate', rotateFrom: 24, distancePx: 22, direction: 'up', easing: 'expo-out', durationMs: 440, unit: 'char', staggerMs: 20 }),
    a('rotate_right', 54, 'Rotate Right', 'rotation', 'Clockwise kinetic swing into place',
      { motion: 'rotate', rotateFrom: -24, distancePx: 22, direction: 'up', easing: 'expo-out', durationMs: 440, unit: 'char', staggerMs: 20 }),
    a('flip_horizontal', 55, 'Flip Horizontal', 'rotation', '3D Y-axis card turn with realistic hinge lighting',
      { motion: 'flip', direction: 'left', rotateFrom: 88, durationMs: 520, easing: 'expo-out', unit: 'char', staggerMs: 24 }),
    a('flip_vertical', 56, 'Flip Vertical', 'rotation', '3D X-axis split-flap hinge with depth shading',
      { motion: 'flip', direction: 'up', rotateFrom: -88, durationMs: 520, easing: 'expo-out', unit: 'char', staggerMs: 24 }),
    a('3d_flip_in', 57, '3D Flip In', 'rotation', 'Staggered 3D perspective hinge — luxury trailer reveal',
      { motion: 'flip', direction: 'up', rotateFrom: -82, scaleFrom: 88, zFromPx: -60, easing: 'damped-snap', durationMs: 560, unit: 'char', staggerMs: 26 },
      false, { featured: true, creatorRef: 'Motion Array / 3D Hinge', aeTechnique: '3D RotateX · Depth Shading' }),
    a('3d_tilt_reveal', 58, '3D Tilt Reveal', 'rotation', 'Cinematic 3D pitch-down with optical mist',
      { motion: 'flip', direction: 'down', rotateFrom: 52, blur: 'light', zFromPx: 70, durationMs: 500, easing: 'expo-out', unit: 'char', staggerMs: 22 }),
    a('perspective_zoom', 59, 'Perspective Zoom', 'rotation', '3D camera fly-in with subtle pitch & lens depth',
      { motion: 'flip', direction: 'center', scaleFrom: 62, rotateFrom: -28, zFromPx: -110, blur: 'light', durationMs: 520, easing: 'expo-out', unit: 'block' }),
    a('spin_reveal', 60, 'Spin Reveal', 'rotation', 'High-torque rotational snap with blur decay',
      { motion: 'rotate', rotateFrom: -110, scaleFrom: 62, blur: 'medium', easing: 'expo-out', durationMs: 520, unit: 'char', staggerMs: 22 }),

    // 7. Mask & Wipe (61-70)
    a('wipe_left', 61, 'Wipe Left', 'mask', 'Precision AE matte wipe left-to-right with leading edge',
      { motion: 'mask', direction: 'left', maskMode: 'wipe_left', durationMs: 480, easing: 'expo-in-out', unit: 'block' }),
    a('wipe_right', 62, 'Wipe Right', 'mask', 'Precision AE matte wipe right-to-left',
      { motion: 'mask', direction: 'right', maskMode: 'wipe_right', durationMs: 480, easing: 'expo-in-out', unit: 'block' }),
    a('wipe_up', 63, 'Wipe Up', 'mask', 'Clean vertical matte reveal from bottom baseline',
      { motion: 'mask', direction: 'up', maskMode: 'wipe_up', distancePx: 14, durationMs: 460, easing: 'expo-out', unit: 'block' }),
    a('wipe_down', 64, 'Wipe Down', 'mask', 'Clean vertical matte reveal from top edge',
      { motion: 'mask', direction: 'down', maskMode: 'wipe_down', distancePx: 14, durationMs: 460, easing: 'expo-out', unit: 'block' }),
    a('center_mask_reveal', 65, 'Center Mask Reveal', 'mask', 'Symmetric aperture opens cleanly from center axis',
      { motion: 'mask', direction: 'center', maskMode: 'center', durationMs: 500, easing: 'expo-in-out', unit: 'block' }),
    a('split_reveal', 66, 'Split Reveal', 'mask', 'Editorial dual-matte split expanding outward',
      { motion: 'mask', direction: 'center', maskMode: 'split', scaleFrom: 96, durationMs: 520, easing: 'expo-in-out', unit: 'block' }),
    a('curtain_reveal', 67, 'Curtain Reveal', 'mask', 'Vox-style documentary curtain unveil with crisp timing',
      { motion: 'mask', direction: 'edges', maskMode: 'curtain', durationMs: 560, easing: 'expo-in-out', unit: 'block' },
      false, { featured: true, creatorRef: 'Vox / Documentary', aeTechnique: 'Symmetric Matte · Expo In-Out' }),
    a('line_reveal', 68, 'Line Reveal', 'mask', 'Accent laser-line sweeps to unveil masked typography',
      { motion: 'mask', direction: 'up', maskMode: 'line', distancePx: 22, durationMs: 520, easing: 'expo-out', fxMode: 'wipe_bar', unit: 'block' },
      false, { featured: true, creatorRef: 'School of Motion', aeTechnique: 'Leading Accent Bar · Matte' }),
    a('gradient_mask_reveal', 69, 'Gradient Mask Reveal', 'mask', 'Feathered alpha-luma gradient sweep across glyphs',
      { motion: 'mask', direction: 'left', maskMode: 'gradient', blur: 'light', durationMs: 580, easing: 'quint-out', unit: 'char', staggerMs: 28 }),
    a('diagonal_wipe', 70, 'Diagonal Wipe', 'mask', '45° cinema blade-wipe across the title',
      { motion: 'mask', direction: 'up-right', maskMode: 'diagonal', durationMs: 500, easing: 'expo-in-out', unit: 'block' }),

    // 8. Typography & Kinetic (71-80)
    a('letter_by_letter', 71, 'Letter by Letter', 'kinetic', 'Staggered per-glyph masked rise with optical polish',
      { motion: 'kinetic', kineticMode: 'letter', direction: 'up', distancePx: 28, masked: true, easing: 'expo-out', staggerMs: 32, durationMs: 520, unit: 'char' }),
    a('word_by_word', 72, 'Word by Word', 'kinetic', 'Signature storytelling pace — clean masked lift per beat',
      { motion: 'kinetic', kineticMode: 'word', direction: 'up', distancePx: 26, masked: true, blur: 'light', easing: 'expo-out', staggerMs: 95, durationMs: 480, unit: 'word' },
      true, { featured: true, creatorRef: 'Ali Abdaal / Storytelling', aeTechnique: 'Priority #3 · Masked Word Beat' }),
    a('typewriter', 73, 'Typewriter', 'kinetic', 'Precision terminal step-reveal with crisp cadence',
      { motion: 'kinetic', kineticMode: 'typewriter', easing: 'linear', staggerMs: 42, durationMs: 620, unit: 'char' }),
    a('character_bounce', 74, 'Character Bounce', 'kinetic', 'Damped kinetic per-letter spring ripple (zero cartoon flop)',
      { motion: 'kinetic', kineticMode: 'char_bounce', direction: 'up', distancePx: 30, easing: 'elastic', staggerMs: 28, durationMs: 560, unit: 'char' }),
    a('character_wave', 75, 'Character Wave', 'kinetic', 'Fluid sine-phase kinetic ribbon across every glyph',
      { motion: 'kinetic', kineticMode: 'char_wave', direction: 'up', distancePx: 24, easing: 'quint-out', staggerMs: 34, durationMs: 640, unit: 'char' }),
    a('staggered_slide_up', 76, 'Staggered Slide Up', 'kinetic', 'Masked domino rise — modern agency reel staple',
      { motion: 'kinetic', direction: 'up', distancePx: 38, masked: true, kineticMode: 'stagger_up', easing: 'expo-out', staggerMs: 38, durationMs: 500, unit: 'char' }),
    a('staggered_slide_left', 77, 'Staggered Slide Left', 'kinetic', 'Domino horizontal whip with subtle directional shear',
      { motion: 'kinetic', direction: 'left', distancePx: 46, kineticMode: 'stagger_left', easing: 'expo-out', blur: 'light', skewMaxDeg: -8, staggerMs: 32, durationMs: 480, unit: 'char' }),
    a('tracking_expand', 78, 'Tracking Expand', 'kinetic', 'Luxury letter-spacing expansion like high-fashion film titles',
      { motion: 'kinetic', kineticMode: 'track_expand', blur: 'light', easing: 'quint-out', durationMs: 660, unit: 'block' }),
    a('tracking_contract', 79, 'Tracking Contract', 'kinetic', 'Wide cinema tracking compresses into razor lock',
      { motion: 'kinetic', kineticMode: 'track_contract', blur: 'light', easing: 'expo-out', durationMs: 640, unit: 'block' },
      false, { featured: true, creatorRef: 'A24 / Luxury Title', aeTechnique: 'Tracking Compression · Expo Out' }),
    a('per_word_highlight', 80, 'Per-Word Highlight Reveal', 'kinetic', 'Active-beat luminance & micro-scale emphasis cascade',
      { motion: 'kinetic', kineticMode: 'word_highlight', scaleFrom: 92, easing: 'damped-snap', staggerMs: 95, durationMs: 520, unit: 'word' }),

    // 9. Glitch & Prism (81-90) — Upgraded to high-end cyber/prism compositing
    a('rgb_glitch', 81, 'RGB Glitch', 'glitch', 'Precision RGB prism aberration snap into clean lock',
      { motion: 'glitch', glitchMode: 'rgb', easing: 'expo-out', durationMs: 380, unit: 'char', staggerMs: 14 }),
    a('digital_glitch', 82, 'Digital Glitch', 'glitch', 'Crisp horizontal slice-jitter with rapid signal lock',
      { motion: 'glitch', glitchMode: 'digital', easing: 'expo-out', durationMs: 400, unit: 'char', staggerMs: 16 }),
    a('horizontal_glitch', 83, 'Horizontal Glitch', 'glitch', 'Controlled horizontal signal tear & instant snap',
      { motion: 'glitch', direction: 'left', glitchMode: 'h_shift', easing: 'expo-out', skewMaxDeg: -10, durationMs: 360, unit: 'block' }),
    a('vertical_glitch', 84, 'Vertical Glitch', 'glitch', 'Vertical sync-hold jitter resolving into sharp text',
      { motion: 'glitch', direction: 'up', glitchMode: 'v_shift', easing: 'expo-out', durationMs: 360, unit: 'char', staggerMs: 16 }),
    a('chromatic_split', 85, 'Chromatic Split', 'glitch', 'Anamorphic cyan/magenta optical lens separation',
      { motion: 'glitch', glitchMode: 'chromatic', scaleFrom: 108, easing: 'expo-out', durationMs: 420, unit: 'block' },
      false, { featured: true, creatorRef: 'Cyber / Prism Reels', aeTechnique: 'RGB Channel Split · Optical Lock' }),
    a('shake_glitch', 86, 'Shake Glitch', 'glitch', 'High-frequency micro-impact camera shake decay',
      { motion: 'glitch', glitchMode: 'shake', scaleFrom: 112, easing: 'expo-out', durationMs: 320, unit: 'block' }),
    a('distortion_reveal', 87, 'Distortion Reveal', 'glitch', 'Skewed optical warp resolves cleanly into razor focus',
      { motion: 'glitch', blur: 'light', glitchMode: 'distort', skewMaxDeg: 18, easing: 'expo-out', durationMs: 440, unit: 'char', staggerMs: 18 }),
    a('pixelate_in', 88, 'Pixelate In', 'glitch', 'Stepped digital quantization resolves into crisp vector',
      { motion: 'glitch', blur: 'medium', glitchMode: 'pixel', easing: 'expo-out', durationMs: 420, unit: 'char', staggerMs: 18 }),
    a('scanline_reveal', 89, 'Scanline Reveal', 'glitch', 'Broadcast CRT scanline sweep with chromatic edge',
      { motion: 'glitch', glitchMode: 'scanline', maskMode: 'wipe_up', easing: 'expo-out', durationMs: 480, unit: 'block' }),
    a('static_flicker', 90, 'Static Flicker', 'glitch', 'Subtle cinema projector gate flicker into steady lock',
      { motion: 'glitch', glitchMode: 'flicker', easing: 'expo-out', durationMs: 360, unit: 'char', staggerMs: 16 }),

    // 10. Premium Cinematic & Emphasis (91-100)
    a('cinematic_rise', 91, 'Cinematic Rise', 'cinematic', 'Slow masked documentary rise with atmospheric blur',
      { motion: 'cinematic', direction: 'up', distancePx: 30, blur: 'light', masked: true, durationMs: 780, easing: 'quint-out', fxMode: 'rise', unit: 'char', staggerMs: 26 }),
    a('light_sweep', 92, 'Light Sweep', 'cinematic', 'Metallic 45° specular glint glides across typography',
      { motion: 'cinematic', fxMode: 'light_sweep', scaleFrom: 98, durationMs: 760, easing: 'quint-out', unit: 'block' },
      false, { featured: true, creatorRef: 'Apple / Metallic Glint', aeTechnique: '45° Specular Sweep · Ease' }),
    a('glow_pulse', 93, 'Glow Pulse', 'cinematic', 'Ambient studio bloom intensifies and settles smoothly',
      { motion: 'cinematic', fxMode: 'glow_pulse', durationMs: 820, easing: 'quint-out', unit: 'block' }),
    a('neon_flicker', 94, 'Neon Flicker', 'cinematic', 'Cinema marquee tube ignition with warm bloom settle',
      { motion: 'cinematic', fxMode: 'neon_flicker', durationMs: 500, easing: 'expo-out', unit: 'char', staggerMs: 22 }),
    a('gradient_flow', 95, 'Gradient Flow', 'cinematic', 'Animated luxury metallic-gold & prism sheen across text',
      { motion: 'cinematic', fxMode: 'gradient_flow', scaleFrom: 97, durationMs: 920, easing: 'quint-out', unit: 'block' },
      true, { featured: true, creatorRef: 'Luxury Brand / AE Gradient', aeTechnique: 'Priority #4 · Specular Flow' }),
    a('shatter_reveal', 96, 'Shatter Reveal', 'cinematic', '3D glyphs converge from scattered angles into lock',
      { motion: 'cinematic', blur: 'medium', scaleFrom: 128, rotateFrom: -12, zFromPx: 110, fxMode: 'shatter', durationMs: 560, easing: 'expo-out', unit: 'char', staggerMs: 24 }),
    a('particle_assemble', 97, 'Particle Assemble', 'cinematic', 'Bokeh mist condenses cleanly into razor typography',
      { motion: 'cinematic', blur: 'heavy', scaleFrom: 120, fxMode: 'particle', durationMs: 620, easing: 'quint-out', unit: 'char', staggerMs: 26 }),
    a('liquid_morph', 98, 'Liquid Morph', 'cinematic', 'Fluid optical viscosity settles into crisp letterforms',
      { motion: 'cinematic', blur: 'medium', scaleFrom: 88, skewMaxDeg: 10, fxMode: 'liquid', durationMs: 640, easing: 'quint-out', unit: 'char', staggerMs: 24 }),
    a('flash_impact', 99, 'Flash Impact', 'cinematic', 'Trailer-grade exposure flash + tight foreground slam',
      { motion: 'cinematic', scaleFrom: 132, zFromPx: 120, easing: 'damped-snap', fxMode: 'flash', durationMs: 340, unit: 'block' }),
    a('cinematic_focus_reveal', 100, 'Cinematic Focus Reveal', 'cinematic', 'Flagship anamorphic rack-focus + 3D zoom + tracking lock',
      { motion: 'cinematic', blur: 'heavy', scaleFrom: 124, zFromPx: 90, fxMode: 'focus_reveal', kineticMode: 'track_contract', durationMs: 660, easing: 'expo-out', unit: 'char', staggerMs: 22 },
      true, { featured: true, creatorRef: 'IMAX / Flagship Cinema', aeTechnique: 'Priority #5 · Rack Focus + Z-Zoom' })
  ];

  const BY_ID = {};
  ANIMATIONS_100.forEach(item => { BY_ID[item.id] = item; });

  /**
   * Reusable single-engine AE frame evaluator:
   * Computes exact transform, 3D Z-depth, directional skewX shear, opacity,
   * optical blurPx, brightness, clipPath, letterSpacingEm, rgbSplitPx, and
   * specular/wipe metadata for any of the 100 animations at progress p in [0, 1].
   */
  function evaluateFrame(idOrProps, rawProgress, itemIndex = 0, totalItems = 0) {
    const base = typeof idOrProps === 'string'
      ? (BY_ID[idOrProps] ? BY_ID[idOrProps].props : DEFAULT_PROPS)
      : Object.assign({}, DEFAULT_PROPS, idOrProps || {});

    let staggerNorm = 0;
    if (base.staggerMs > 0 && itemIndex > 0) {
      const rawStagger = (itemIndex * base.staggerMs) / Math.max(base.durationMs, 150);
      if (totalItems > 1) {
        const totalSpan = Math.min(0.62, ((totalItems - 1) * base.staggerMs) / Math.max(base.durationMs, 150));
        staggerNorm = (itemIndex / (totalItems - 1)) * totalSpan;
      } else {
        staggerNorm = Math.min(0.62, rawStagger);
      }
    }
    const pRaw = Math.max(0, Math.min(1, (rawProgress - staggerNorm) / Math.max(0.18, 1 - staggerNorm)));
    const p = base.invertOut ? (1 - pRaw) : pRaw;
    const e = evalEasing(base.easing, p);
    const inv = 1 - e;

    // Velocity envelope: 0 at exact p=0 and p=1, peaks during mid-launch
    const motionEnvelope = Math.sin(p * Math.PI) * Math.max(0, inv);

    let tx = 0, ty = 0;
    const d = base.distancePx || 36;
    const wantsTranslation =
      base.motion === 'slide' ||
      base.motion === 'cinematic' ||
      base.motion === 'mask' ||
      base.motion === 'rotate' ||
      base.kineticMode === 'letter' ||
      base.kineticMode === 'word' ||
      base.kineticMode === 'char_bounce' ||
      base.kineticMode === 'char_wave' ||
      base.kineticMode === 'stagger_up' ||
      base.kineticMode === 'stagger_left';

    if (wantsTranslation && base.direction && base.direction !== 'center') {
      if (base.direction === 'left') tx = d * inv;
      else if (base.direction === 'right') tx = -d * inv;
      else if (base.direction === 'up') ty = d * inv;
      else if (base.direction === 'down') ty = -d * inv;
      else if (base.direction === 'up-left') { tx = d * 0.7 * inv; ty = d * 0.7 * inv; }
      else if (base.direction === 'up-right') { tx = -d * 0.7 * inv; ty = d * 0.7 * inv; }
      else if (base.direction === 'down-left') { tx = d * 0.7 * inv; ty = -d * 0.7 * inv; }
      else if (base.direction === 'down-right') { tx = -d * 0.7 * inv; ty = -d * 0.7 * inv; }
      else if (base.direction === 'edges') tx = (itemIndex % 2 === 0 ? -1 : 1) * d * inv;
    }

    // Special kinetic wave / shatter scatter offsets (strictly 0 at p=1)
    if (base.kineticMode === 'char_wave') {
      ty += Math.sin(p * Math.PI * 2 + itemIndex * 0.55) * 14 * Math.max(0, inv);
    }
    if (base.fxMode === 'shatter') {
      const sign = itemIndex % 2 === 0 ? -1 : 1;
      tx += sign * (18 + (itemIndex % 3) * 10) * inv;
      ty += ((itemIndex % 3) - 1) * 18 * inv;
    }

    // Scale (with subtle squash-stretch for rubber band, exact at p=0 & p=1)
    let scale = (base.scaleFrom + (base.scaleTo - base.scaleFrom) * e) / 100;
    let scaleX = scale;
    let scaleY = scale;
    if (base.fxMode === 'rubber') {
      const stretch = Math.sin(p * Math.PI * 2.5) * 0.14 * Math.max(0, inv);
      scaleX = scale + stretch;
      scaleY = Math.max(0.5, scale - stretch * 0.7);
    }

    const rotateDeg = base.rotateFrom + (base.rotateTo - base.rotateFrom) * e;
    const tz = (base.zFromPx || 0) * inv;
    const skewXDeg = (base.skewMaxDeg || 0) * motionEnvelope * 1.65;

    // Opacity curve: rapid clean reveal so text never looks muddy mid-flight
    let opacityNorm = (base.opacityFrom + (base.opacityTo - base.opacityFrom) * Math.min(1, Math.pow(p, 0.72) * 1.35)) / 100;
    if (base.kineticMode === 'typewriter') {
      opacityNorm = p > 0.08 ? 1 : 0;
    } else if (base.fxMode === 'pulse') {
      opacityNorm = 0.55 + 0.45 * Math.cos((1 - p) * Math.PI * 2);
    } else if (base.glitchMode === 'flicker' || base.fxMode === 'neon_flicker') {
      if (p < 0.75) {
        const flick = Math.sin(p * 42 + itemIndex * 2.1);
        opacityNorm = flick > -0.25 ? Math.min(1, 0.35 + p) : 0.15;
      } else {
        opacityNorm = 1;
      }
    }
    const opacity = Math.max(0, Math.min(1, opacityNorm));

    // Optical motion blur: preserves exact BLUR_PX[blur] at p=0 and 0 at p=1
    const baseBlur = BLUR_PX[base.blur] || 0;
    const blurFactor = Math.max(0, inv);
    const blurPx = baseBlur * Math.pow(blurFactor, 1.3);

    // Mask & wipe clip paths
    let clipPath = 'none';
    if (base.maskMode === 'wipe_left') clipPath = `inset(0 ${Math.round(Math.max(0, inv) * 100)}% 0 0)`;
    else if (base.maskMode === 'wipe_right') clipPath = `inset(0 0 0 ${Math.round(Math.max(0, inv) * 100)}%)`;
    else if (base.maskMode === 'wipe_up' || base.maskMode === 'line') clipPath = `inset(${Math.round(Math.max(0, inv) * 100)}% 0 0 0)`;
    else if (base.maskMode === 'wipe_down') clipPath = `inset(0 0 ${Math.round(Math.max(0, inv) * 100)}% 0)`;
    else if (base.maskMode === 'center' || base.maskMode === 'curtain' || base.maskMode === 'split') {
      const half = Math.round(Math.max(0, inv) * 50);
      clipPath = `inset(0 ${half}% 0 ${half}%)`;
    } else if (base.maskMode === 'diagonal') {
      const pct = Math.round(Math.max(0, Math.min(1.4, e * 1.4)) * 100);
      clipPath = `polygon(0 0, ${pct}% 0, ${Math.max(0, pct - 35)}% 100%, 0 100%)`;
    }

    // Tracking compression / expansion
    let letterSpacingEm = 0;
    if (base.kineticMode === 'track_expand') letterSpacingEm = 0.18 * e - 0.04;
    else if (base.kineticMode === 'track_contract') letterSpacingEm = 0.28 * Math.max(0, inv);

    // Precision RGB prism / glitch displacement (zero at p=0 & p=1)
    let rgbSplitPx = 0;
    if (base.motion === 'glitch') {
      const decay = Math.max(0, inv) * Math.sin(pRaw * Math.PI);
      rgbSplitPx = Math.round(7 * decay * Math.sin(pRaw * Math.PI * 6));
      if (base.glitchMode === 'chromatic') {
        rgbSplitPx = Number((8 * Math.max(0, inv)).toFixed(2));
      }
      if (base.glitchMode === 'shake' || base.glitchMode === 'h_shift' || base.glitchMode === 'digital') {
        tx += Math.round(9 * decay * Math.sin(pRaw * Math.PI * 10 + itemIndex));
      }
      if (base.glitchMode === 'v_shift') {
        ty += Math.round(7 * decay * Math.cos(pRaw * Math.PI * 9 + itemIndex));
      }
    }

    // 3D hinge shading & exposure flash brightness
    let brightness = 1;
    if (base.motion === 'flip') {
      brightness = Math.max(0.45, Math.min(1, 1 - Math.abs(rotateDeg) / 140));
    } else if (base.fxMode === 'flash') {
      brightness = 1 + 0.75 * Math.exp(-Math.pow((p - 0.18) / 0.16, 2));
    } else if (base.fxMode === 'light_fade') {
      brightness = 1 + 0.45 * Math.max(0, inv);
    }

    // Specular sweep / glow intensity metadata
    const specularPct = (base.fxMode === 'light_sweep' || base.fxMode === 'gradient_flow')
      ? Number((-30 + p * 160).toFixed(1))
      : -100;
    const glowIntensity = (base.fxMode === 'glow_pulse' || base.fxMode === 'neon_flicker' || base.fxMode === 'light_fade')
      ? Number((Math.sin(p * Math.PI) * 0.9 + (base.fxMode === 'neon_flicker' ? 0.35 : 0)).toFixed(3))
      : 0;

    return {
      tx: Number(tx.toFixed(2)),
      ty: Number(ty.toFixed(2)),
      tz: Number(tz.toFixed(2)),
      scale: Number(scale.toFixed(4)),
      scaleX: Number(scaleX.toFixed(4)),
      scaleY: Number(scaleY.toFixed(4)),
      skewXDeg: Number(skewXDeg.toFixed(2)),
      rotateDeg: Number(rotateDeg.toFixed(2)),
      opacity: Number(opacity.toFixed(3)),
      blurPx: Number(blurPx.toFixed(2)),
      brightness: Number(brightness.toFixed(3)),
      clipPath,
      letterSpacingEm: Number(letterSpacingEm.toFixed(3)),
      rgbSplitPx,
      specularPct,
      glowIntensity,
      masked: Boolean(base.masked),
      easingCss: EASINGS_CSS[base.easing] || EASINGS_CSS['expo-out']
    };
  }

  /**
   * Generates a CSS transform + filter + prism style object from evaluated frame state
   */
  function frameToCssStyle(frame, props) {
    const p = props || DEFAULT_PROPS;
    const parts = [];
    if (p.motion === 'flip' || Math.abs(frame.tz || 0) > 0.5) {
      parts.push('perspective(720px)');
    }
    parts.push(`translate3d(${frame.tx}px, ${frame.ty}px, ${frame.tz || 0}px)`);
    if (frame.scaleX !== undefined && frame.scaleY !== undefined && Math.abs(frame.scaleX - frame.scaleY) > 0.002) {
      parts.push(`scale(${frame.scaleX}, ${frame.scaleY})`);
    } else {
      parts.push(`scale(${frame.scale})`);
    }
    if (frame.skewXDeg && Math.abs(frame.skewXDeg) > 0.05) {
      parts.push(`skewX(${frame.skewXDeg}deg)`);
    }
    if (p.motion === 'flip') {
      const axis = (p.direction === 'left' || p.direction === 'right') ? 'rotateY' : 'rotateX';
      parts.push(`${axis}(${frame.rotateDeg}deg)`);
    } else if (frame.rotateDeg !== 0) {
      parts.push(`rotate(${frame.rotateDeg}deg)`);
    }

    const filters = [];
    if (frame.blurPx > 0.1) filters.push(`blur(${frame.blurPx}px)`);
    if (frame.brightness !== undefined && Math.abs(frame.brightness - 1) > 0.015) {
      filters.push(`brightness(${frame.brightness})`);
    }

    let textShadow = '';
    if (frame.rgbSplitPx) {
      textShadow = `${frame.rgbSplitPx}px 0 rgba(0,229,255,0.88), ${-frame.rgbSplitPx}px 0 rgba(255,42,95,0.88)`;
    } else if (frame.glowIntensity > 0.05) {
      const g = Math.round(frame.glowIntensity * 28);
      textShadow = `0 0 ${g}px rgba(255,214,102,0.55), 0 0 ${Math.round(g * 1.8)}px rgba(255,255,255,0.32)`;
    }

    return {
      transform: parts.join(' '),
      opacity: String(frame.opacity),
      filter: filters.length ? filters.join(' ') : 'none',
      clipPath: frame.clipPath,
      letterSpacing: frame.letterSpacingEm ? `${frame.letterSpacingEm}em` : '',
      textShadow
    };
  }

  const GanaAnimationEngine = {
    version: '2.0.0',
    categories: ANIMATION_CATEGORIES,
    animations: ANIMATIONS_100,
    blurMap: BLUR_PX,
    easingsCss: EASINGS_CSS,
    getById(id) { return BY_ID[id] || ANIMATIONS_100[0]; },
    getByCategory(catId) {
      if (!catId || catId === 'all') return ANIMATIONS_100;
      if (catId === 'priority') return ANIMATIONS_100.filter(x => x.priority);
      if (catId === 'featured') return ANIMATIONS_100.filter(x => x.featured);
      return ANIMATIONS_100.filter(x => x.category === catId);
    },
    getPriorityAnimations() { return ANIMATIONS_100.filter(x => x.priority); },
    getFeaturedAnimations() { return ANIMATIONS_100.filter(x => x.featured); },
    evalEasing,
    evaluateFrame,
    frameToCssStyle
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = GanaAnimationEngine;
  }
  if (root) {
    root.GanaAnimationEngine = GanaAnimationEngine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
