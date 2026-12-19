/**
 * Gana Captions Studio — Reusable Property-Driven 100-Animation Engine
 *
 * Instead of 100 hardcoded animation engines, every animation is defined as a
 * compact property descriptor over reusable motion primitives:
 *   - direction: 'left' | 'right' | 'up' | 'down' | 'up-left' | 'up-right' | 'down-left' | 'down-right' | 'center' | 'edges'
 *   - motion: 'slide' | 'scale' | 'rotate' | 'flip' | 'fade' | 'mask' | 'kinetic' | 'glitch' | 'cinematic'
 *   - blur: 'none' | 'light' | 'medium' | 'heavy'
 *   - easing: 'linear' | 'ease-out' | 'ease-in-out' | 'back' | 'elastic' | 'bounce'
 *   - durationMs: 150..1000
 *   - staggerMs: 0..200
 *   - opacityFrom / opacityTo: 0..100 (%)
 *   - scaleFrom / scaleTo: 0..200 (%)
 *   - rotateFrom / rotateTo: -360..360 (deg)
 */
(function (root) {
  'use strict';

  const BLUR_PX = { none: 0, light: 4, medium: 9, heavy: 16 };

  const EASINGS_CSS = {
    'linear': 'linear',
    'ease-out': 'cubic-bezier(0.22, 1, 0.36, 1)',
    'ease-in-out': 'cubic-bezier(0.65, 0, 0.35, 1)',
    'back': 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    'elastic': 'cubic-bezier(0.28, 1.85, 0.45, 0.96)',
    'bounce': 'cubic-bezier(0.22, 1.4, 0.36, 1)'
  };

  function evalEasing(name, t) {
    const x = Math.max(0, Math.min(1, t));
    if (name === 'linear') return x;
    if (name === 'ease-in-out') return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    if (name === 'back') {
      const c1 = 1.70158, c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    if (name === 'elastic') {
      if (x === 0 || x === 1) return x;
      return Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
    }
    if (name === 'bounce') {
      const n1 = 7.5625, d1 = 2.75;
      let u = x;
      if (u < 1 / d1) return n1 * u * u;
      if (u < 2 / d1) return n1 * (u -= 1.5 / d1) * u + 0.75;
      if (u < 2.5 / d1) return n1 * (u -= 2.25 / d1) * u + 0.9375;
      return n1 * (u -= 2.625 / d1) * u + 0.984375;
    }
    // default ease-out
    return 1 - Math.pow(1 - x, 3);
  }

  const DEFAULT_PROPS = {
    direction: 'center',
    motion: 'fade',
    blur: 'none',
    easing: 'ease-out',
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
    fxMode: null
  };

  function a(id, num, name, category, desc, overrides, priority) {
    return {
      id, num, name, category, desc,
      priority: Boolean(priority),
      props: Object.assign({}, DEFAULT_PROPS, overrides)
    };
  }

  const ANIMATION_CATEGORIES = [
    { id: 'priority', label: 'Priority Picks (5)' },
    { id: 'slide', label: '1. Slide & Directional' },
    { id: 'blur', label: '2. Blur & Motion' },
    { id: 'fade', label: '3. Fade & Reveal' },
    { id: 'scale', label: '4. Scale & Pop' },
    { id: 'bounce', label: '5. Bounce & Elastic' },
    { id: 'rotation', label: '6. Rotation & 3D' },
    { id: 'mask', label: '7. Mask & Wipe' },
    { id: 'kinetic', label: '8. Typography & Kinetic' },
    { id: 'glitch', label: '9. Glitch & Distortion' },
    { id: 'cinematic', label: '10. Premium Cinematic' }
  ];

  // Exact 100 animations (10 per category) defined via reusable properties
  const ANIMATIONS_100 = [
    // 1. Slide & Directional (1-10)
    a('slide_left', 1, 'Slide Left', 'slide', 'Enters from right to left', { motion: 'slide', direction: 'left', distancePx: 48, durationMs: 360 }),
    a('slide_right', 2, 'Slide Right', 'slide', 'Enters from left to right', { motion: 'slide', direction: 'right', distancePx: 48, durationMs: 360 }),
    a('slide_up', 3, 'Slide Up', 'slide', 'Moves from bottom to top', { motion: 'slide', direction: 'up', distancePx: 36, durationMs: 340 }),
    a('slide_down', 4, 'Slide Down', 'slide', 'Moves from top to bottom', { motion: 'slide', direction: 'down', distancePx: 36, durationMs: 340 }),
    a('diagonal_up_left', 5, 'Diagonal Up Left', 'slide', 'Moves diagonally upwards left', { motion: 'slide', direction: 'up-left', distancePx: 40, durationMs: 380 }),
    a('diagonal_up_right', 6, 'Diagonal Up Right', 'slide', 'Moves diagonally upwards right', { motion: 'slide', direction: 'up-right', distancePx: 40, durationMs: 380 }),
    a('diagonal_down_left', 7, 'Diagonal Down Left', 'slide', 'Moves diagonally downwards left', { motion: 'slide', direction: 'down-left', distancePx: 40, durationMs: 380 }),
    a('diagonal_down_right', 8, 'Diagonal Down Right', 'slide', 'Moves diagonally downwards right', { motion: 'slide', direction: 'down-right', distancePx: 40, durationMs: 380 }),
    a('center_slide_out', 9, 'Center Slide Out', 'slide', 'Moves from centre towards edges', { motion: 'slide', direction: 'center', scaleFrom: 76, distancePx: 24, durationMs: 420 }),
    a('edge_slide_in', 10, 'Edge Slide In', 'slide', 'Enters from screen edges', { motion: 'slide', direction: 'edges', distancePx: 72, durationMs: 400 }),

    // 2. Blur & Motion (11-20)
    a('blur_slide_left', 11, 'Blur Slide Left', 'blur', 'Left movement with blur', { motion: 'slide', direction: 'left', blur: 'medium', distancePx: 46, durationMs: 340 }),
    a('blur_slide_right', 12, 'Blur Slide Right', 'blur', 'Right movement with blur', { motion: 'slide', direction: 'right', blur: 'medium', distancePx: 46, durationMs: 340 }),
    a('blur_slide_up', 13, 'Blur Slide Up', 'blur', 'Upward movement with blur — sharp finish', { motion: 'slide', direction: 'up', blur: 'medium', distancePx: 34, durationMs: 360 }, true),
    a('blur_slide_down', 14, 'Blur Slide Down', 'blur', 'Downward movement with blur', { motion: 'slide', direction: 'down', blur: 'medium', distancePx: 34, durationMs: 360 }),
    a('directional_motion_blur', 15, 'Directional Motion Blur', 'blur', 'Directional motion trails', { motion: 'slide', direction: 'left', blur: 'heavy', distancePx: 64, durationMs: 280, easing: 'back' }),
    a('zoom_blur_in', 16, 'Zoom Blur In', 'blur', 'Zooms in with radial blur', { motion: 'scale', scaleFrom: 138, blur: 'heavy', durationMs: 380 }),
    a('zoom_blur_out', 17, 'Zoom Blur Out', 'blur', 'Zooms out with radial blur', { motion: 'scale', scaleFrom: 72, blur: 'heavy', durationMs: 380 }),
    a('focus_pull_in', 18, 'Focus Pull In', 'blur', 'Starts blurred, becomes sharp', { motion: 'fade', blur: 'heavy', scaleFrom: 106, durationMs: 480 }),
    a('focus_pull_out', 19, 'Focus Pull Out', 'blur', 'Starts sharp, becomes blurred', { motion: 'fade', blur: 'heavy', invertOut: true, scaleTo: 108, durationMs: 460 }),
    a('speed_blur_reveal', 20, 'Speed Blur Reveal', 'blur', 'Fast blurred entry, sharp finish', { motion: 'slide', direction: 'right', blur: 'heavy', distancePx: 70, durationMs: 220 }),

    // 3. Fade & Reveal (21-30)
    a('fade_in', 21, 'Fade In', 'fade', 'Gradually appears', { motion: 'fade', durationMs: 420 }),
    a('fade_out', 22, 'Fade Out', 'fade', 'Gradually disappears', { motion: 'fade', invertOut: true, opacityFrom: 100, opacityTo: 0, durationMs: 420 }),
    a('fade_up', 23, 'Fade Up', 'fade', 'Fades in while moving up', { motion: 'slide', direction: 'up', distancePx: 22, durationMs: 420 }),
    a('fade_down', 24, 'Fade Down', 'fade', 'Fades in while moving down', { motion: 'slide', direction: 'down', distancePx: 22, durationMs: 420 }),
    a('fade_left', 25, 'Fade Left', 'fade', 'Fades in while moving left', { motion: 'slide', direction: 'left', distancePx: 24, durationMs: 420 }),
    a('fade_right', 26, 'Fade Right', 'fade', 'Fades in while moving right', { motion: 'slide', direction: 'right', distancePx: 24, durationMs: 420 }),
    a('soft_reveal', 27, 'Soft Reveal', 'fade', 'Smoothly reveals the text', { motion: 'fade', blur: 'light', scaleFrom: 96, durationMs: 520, easing: 'ease-in-out' }),
    a('cinematic_fade', 28, 'Cinematic Fade', 'fade', 'Slow, elegant appearance', { motion: 'fade', blur: 'light', durationMs: 820, easing: 'ease-in-out' }),
    a('opacity_pulse', 29, 'Opacity Pulse', 'fade', 'Repeated opacity variation', { motion: 'fade', opacityFrom: 35, opacityTo: 100, durationMs: 700, fxMode: 'pulse' }),
    a('light_fade_reveal', 30, 'Light Fade Reveal', 'fade', 'Appears with a soft light effect', { motion: 'fade', blur: 'light', fxMode: 'light_fade', durationMs: 540 }),

    // 4. Scale & Pop (31-40)
    a('scale_in', 31, 'Scale In', 'scale', 'Grows from small to normal', { motion: 'scale', scaleFrom: 65, durationMs: 320 }),
    a('scale_out', 32, 'Scale Out', 'scale', 'Shrinks away', { motion: 'scale', invertOut: true, scaleFrom: 100, scaleTo: 60, durationMs: 320 }),
    a('pop_in', 33, 'Pop In', 'scale', 'Quickly pops into view', { motion: 'scale', scaleFrom: 55, easing: 'back', durationMs: 240 }),
    a('pop_out', 34, 'Pop Out', 'scale', 'Pops away', { motion: 'scale', invertOut: true, scaleFrom: 100, scaleTo: 45, easing: 'back', durationMs: 240 }),
    a('micro_pop', 35, 'Micro Pop', 'scale', 'Small, controlled scale pop', { motion: 'scale', scaleFrom: 90, easing: 'back', durationMs: 200 }),
    a('overshoot_scale', 36, 'Overshoot Scale', 'scale', 'Grows past its final size, then settles', { motion: 'scale', scaleFrom: 62, easing: 'back', durationMs: 340 }, true),
    a('zoom_in', 37, 'Zoom In', 'scale', 'Enlarges from the centre', { motion: 'scale', scaleFrom: 40, durationMs: 420 }),
    a('zoom_out', 38, 'Zoom Out', 'scale', 'Reduces from a larger size', { motion: 'scale', scaleFrom: 145, durationMs: 360 }),
    a('slow_cinematic_zoom', 39, 'Slow Cinematic Zoom', 'scale', 'Gradual cinematic enlargement', { motion: 'scale', scaleFrom: 92, scaleTo: 106, durationMs: 920, easing: 'linear' }),
    a('elastic_scale', 40, 'Elastic Scale', 'scale', 'Flexible, spring-like scaling', { motion: 'scale', scaleFrom: 58, easing: 'elastic', durationMs: 520 }),

    // 5. Bounce & Elastic (41-50)
    a('bounce_in', 41, 'Bounce In', 'bounce', 'Bounces into position', { motion: 'scale', scaleFrom: 50, easing: 'bounce', durationMs: 520 }),
    a('bounce_up', 42, 'Bounce Up', 'bounce', 'Bounces upward', { motion: 'slide', direction: 'up', distancePx: 44, easing: 'bounce', durationMs: 520 }),
    a('bounce_down', 43, 'Bounce Down', 'bounce', 'Drops and bounces', { motion: 'slide', direction: 'down', distancePx: 44, easing: 'bounce', durationMs: 540 }),
    a('bounce_left', 44, 'Bounce Left', 'bounce', 'Bounces horizontally from left', { motion: 'slide', direction: 'right', distancePx: 48, easing: 'bounce', durationMs: 500 }),
    a('bounce_right', 45, 'Bounce Right', 'bounce', 'Bounces horizontally from right', { motion: 'slide', direction: 'left', distancePx: 48, easing: 'bounce', durationMs: 500 }),
    a('rubber_band', 46, 'Rubber Band', 'bounce', 'Stretches and returns', { motion: 'scale', scaleFrom: 75, easing: 'elastic', fxMode: 'rubber', durationMs: 560 }),
    a('spring_in', 47, 'Spring In', 'bounce', 'Spring-like entrance', { motion: 'slide', direction: 'up', distancePx: 30, scaleFrom: 82, easing: 'elastic', durationMs: 520 }),
    a('elastic_drop', 48, 'Elastic Drop', 'bounce', 'Drops with elastic settling', { motion: 'slide', direction: 'down', distancePx: 52, easing: 'elastic', durationMs: 580 }),
    a('overshoot_bounce', 49, 'Overshoot Bounce', 'bounce', 'Overshoots and rebounds', { motion: 'scale', scaleFrom: 60, distancePx: 24, direction: 'up', easing: 'back', durationMs: 420 }),
    a('soft_spring_reveal', 50, 'Soft Spring Reveal', 'bounce', 'Subtle spring entrance', { motion: 'slide', direction: 'up', distancePx: 18, scaleFrom: 92, easing: 'back', durationMs: 400 }),

    // 6. Rotation & 3D (51-60)
    a('rotate_in', 51, 'Rotate In', 'rotation', 'Rotates into position', { motion: 'rotate', rotateFrom: -22, scaleFrom: 82, easing: 'back', durationMs: 420 }),
    a('rotate_out', 52, 'Rotate Out', 'rotation', 'Rotates away', { motion: 'rotate', invertOut: true, rotateTo: 24, scaleTo: 78, durationMs: 420 }),
    a('rotate_left', 53, 'Rotate Left', 'rotation', 'Rotates counterclockwise', { motion: 'rotate', rotateFrom: 35, durationMs: 400 }),
    a('rotate_right', 54, 'Rotate Right', 'rotation', 'Rotates clockwise', { motion: 'rotate', rotateFrom: -35, durationMs: 400 }),
    a('flip_horizontal', 55, 'Flip Horizontal', 'rotation', 'Horizontal 3D flip', { motion: 'flip', direction: 'left', rotateFrom: 90, durationMs: 480 }),
    a('flip_vertical', 56, 'Flip Vertical', 'rotation', 'Vertical 3D flip', { motion: 'flip', direction: 'up', rotateFrom: -90, durationMs: 480 }),
    a('3d_flip_in', 57, '3D Flip In', 'rotation', 'Three-dimensional entrance', { motion: 'flip', direction: 'up', rotateFrom: -75, scaleFrom: 85, easing: 'back', durationMs: 520 }),
    a('3d_tilt_reveal', 58, '3D Tilt Reveal', 'rotation', 'Tilts into view', { motion: 'flip', direction: 'down', rotateFrom: 45, blur: 'light', durationMs: 460 }),
    a('perspective_zoom', 59, 'Perspective Zoom', 'rotation', 'Zooms with perspective', { motion: 'flip', direction: 'center', scaleFrom: 55, rotateFrom: -25, durationMs: 480 }),
    a('spin_reveal', 60, 'Spin Reveal', 'rotation', 'Spins into position', { motion: 'rotate', rotateFrom: -180, scaleFrom: 50, easing: 'ease-out', durationMs: 540 }),

    // 7. Mask & Wipe (61-70)
    a('wipe_left', 61, 'Wipe Left', 'mask', 'Reveals from left', { motion: 'mask', direction: 'left', maskMode: 'wipe_left', durationMs: 420 }),
    a('wipe_right', 62, 'Wipe Right', 'mask', 'Reveals from right', { motion: 'mask', direction: 'right', maskMode: 'wipe_right', durationMs: 420 }),
    a('wipe_up', 63, 'Wipe Up', 'mask', 'Reveals from bottom', { motion: 'mask', direction: 'up', maskMode: 'wipe_up', durationMs: 400 }),
    a('wipe_down', 64, 'Wipe Down', 'mask', 'Reveals from top', { motion: 'mask', direction: 'down', maskMode: 'wipe_down', durationMs: 400 }),
    a('center_mask_reveal', 65, 'Center Mask Reveal', 'mask', 'Reveals from centre', { motion: 'mask', direction: 'center', maskMode: 'center', durationMs: 440 }),
    a('split_reveal', 66, 'Split Reveal', 'mask', 'Two halves reveal outward', { motion: 'mask', direction: 'center', maskMode: 'split', durationMs: 460 }),
    a('curtain_reveal', 67, 'Curtain Reveal', 'mask', 'Opens like curtains', { motion: 'mask', direction: 'edges', maskMode: 'curtain', durationMs: 500 }),
    a('line_reveal', 68, 'Line Reveal', 'mask', 'Reveals through a moving line', { motion: 'mask', direction: 'up', maskMode: 'line', durationMs: 440 }),
    a('gradient_mask_reveal', 69, 'Gradient Mask Reveal', 'mask', 'Uses a gradient mask', { motion: 'mask', direction: 'left', maskMode: 'gradient', durationMs: 520 }),
    a('diagonal_wipe', 70, 'Diagonal Wipe', 'mask', 'Diagonal text reveal', { motion: 'mask', direction: 'up-right', maskMode: 'diagonal', durationMs: 460 }),

    // 8. Typography & Kinetic (71-80)
    a('letter_by_letter', 71, 'Letter by Letter', 'kinetic', 'Characters appear individually', { motion: 'kinetic', kineticMode: 'letter', staggerMs: 40, durationMs: 480 }),
    a('word_by_word', 72, 'Word by Word', 'kinetic', 'Words appear individually — storytelling pace', { motion: 'kinetic', kineticMode: 'word', staggerMs: 110, durationMs: 460 }, true),
    a('typewriter', 73, 'Typewriter', 'kinetic', 'Simulated typing effect', { motion: 'kinetic', kineticMode: 'typewriter', staggerMs: 45, durationMs: 600 }),
    a('character_bounce', 74, 'Character Bounce', 'kinetic', 'Each character bounces', { motion: 'kinetic', kineticMode: 'char_bounce', easing: 'bounce', staggerMs: 35, durationMs: 540 }),
    a('character_wave', 75, 'Character Wave', 'kinetic', 'Characters move in a wave', { motion: 'kinetic', kineticMode: 'char_wave', staggerMs: 45, durationMs: 620 }),
    a('staggered_slide_up', 76, 'Staggered Slide Up', 'kinetic', 'Words slide upwards sequentially', { motion: 'kinetic', direction: 'up', kineticMode: 'stagger_up', staggerMs: 90, durationMs: 440 }),
    a('staggered_slide_left', 77, 'Staggered Slide Left', 'kinetic', 'Words slide left sequentially', { motion: 'kinetic', direction: 'left', kineticMode: 'stagger_left', staggerMs: 90, durationMs: 440 }),
    a('tracking_expand', 78, 'Tracking Expand', 'kinetic', 'Letter spacing expands', { motion: 'kinetic', kineticMode: 'track_expand', durationMs: 560 }),
    a('tracking_contract', 79, 'Tracking Contract', 'kinetic', 'Letter spacing contracts', { motion: 'kinetic', kineticMode: 'track_contract', durationMs: 560 }),
    a('per_word_highlight', 80, 'Per-Word Highlight Reveal', 'kinetic', 'Words highlight sequentially', { motion: 'kinetic', kineticMode: 'word_highlight', staggerMs: 120, durationMs: 520 }),

    // 9. Glitch & Distortion (81-90)
    a('rgb_glitch', 81, 'RGB Glitch', 'glitch', 'Red, green and blue channel separation', { motion: 'glitch', glitchMode: 'rgb', durationMs: 360 }),
    a('digital_glitch', 82, 'Digital Glitch', 'glitch', 'Digital distortion effect', { motion: 'glitch', glitchMode: 'digital', durationMs: 380 }),
    a('horizontal_glitch', 83, 'Horizontal Glitch', 'glitch', 'Horizontal displacement', { motion: 'glitch', direction: 'left', glitchMode: 'h_shift', durationMs: 340 }),
    a('vertical_glitch', 84, 'Vertical Glitch', 'glitch', 'Vertical displacement', { motion: 'glitch', direction: 'up', glitchMode: 'v_shift', durationMs: 340 }),
    a('chromatic_split', 85, 'Chromatic Split', 'glitch', 'Coloured edge separation', { motion: 'glitch', glitchMode: 'chromatic', durationMs: 360 }),
    a('shake_glitch', 86, 'Shake Glitch', 'glitch', 'Rapid controlled displacement', { motion: 'glitch', glitchMode: 'shake', durationMs: 300 }),
    a('distortion_reveal', 87, 'Distortion Reveal', 'glitch', 'Distorted text becomes normal', { motion: 'glitch', blur: 'light', glitchMode: 'distort', durationMs: 420 }),
    a('pixelate_in', 88, 'Pixelate In', 'glitch', 'Pixels resolve into text', { motion: 'glitch', blur: 'medium', glitchMode: 'pixel', durationMs: 400 }),
    a('scanline_reveal', 89, 'Scanline Reveal', 'glitch', 'Scanning-line appearance', { motion: 'glitch', glitchMode: 'scanline', durationMs: 440 }),
    a('static_flicker', 90, 'Static Flicker', 'glitch', 'Brief electronic flicker', { motion: 'glitch', glitchMode: 'flicker', durationMs: 320 }),

    // 10. Premium Cinematic & Emphasis (91-100)
    a('cinematic_rise', 91, 'Cinematic Rise', 'cinematic', 'Slow upward cinematic entrance', { motion: 'cinematic', direction: 'up', distancePx: 26, blur: 'light', durationMs: 760, fxMode: 'rise' }),
    a('light_sweep', 92, 'Light Sweep', 'cinematic', 'Light travels across the text', { motion: 'cinematic', fxMode: 'light_sweep', durationMs: 720 }),
    a('glow_pulse', 93, 'Glow Pulse', 'cinematic', 'Glow softly intensifies and fades', { motion: 'cinematic', fxMode: 'glow_pulse', durationMs: 800 }),
    a('neon_flicker', 94, 'Neon Flicker', 'cinematic', 'Neon-style light flicker', { motion: 'cinematic', fxMode: 'neon_flicker', durationMs: 460 }),
    a('gradient_flow', 95, 'Gradient Flow', 'cinematic', 'Animated luxury gradient moves across text', { motion: 'cinematic', fxMode: 'gradient_flow', durationMs: 900 }, true),
    a('shatter_reveal', 96, 'Shatter Reveal', 'cinematic', 'Pieces assemble into text', { motion: 'cinematic', blur: 'medium', scaleFrom: 124, rotateFrom: -8, fxMode: 'shatter', durationMs: 520 }),
    a('particle_assemble', 97, 'Particle Assemble', 'cinematic', 'Particles form the text', { motion: 'cinematic', blur: 'heavy', scaleFrom: 118, fxMode: 'particle', durationMs: 580 }),
    a('liquid_morph', 98, 'Liquid Morph', 'cinematic', 'Letters transition with fluid distortion', { motion: 'cinematic', blur: 'medium', scaleFrom: 88, fxMode: 'liquid', durationMs: 620 }),
    a('flash_impact', 99, 'Flash Impact', 'cinematic', 'Brief flash with a strong entrance', { motion: 'cinematic', scaleFrom: 126, easing: 'back', fxMode: 'flash', durationMs: 280 }),
    a('cinematic_focus_reveal', 100, 'Cinematic Focus Reveal', 'cinematic', 'Blur, zoom and focus combination', { motion: 'cinematic', blur: 'heavy', scaleFrom: 124, fxMode: 'focus_reveal', durationMs: 620 }, true)
  ];

  const BY_ID = {};
  ANIMATIONS_100.forEach(item => { BY_ID[item.id] = item; });

  /**
   * Reusable single-engine evaluator: computes exact transform, opacity, blurPx,
   * letterSpacingEm, clipPath, and rgbSplitPx for any of the 100 animations
   * (or any custom property overrides) at progress p in [0, 1].
   */
  function evaluateFrame(idOrProps, rawProgress, itemIndex = 0) {
    const base = typeof idOrProps === 'string'
      ? (BY_ID[idOrProps] ? BY_ID[idOrProps].props : DEFAULT_PROPS)
      : Object.assign({}, DEFAULT_PROPS, idOrProps || {});

    const staggerNorm = base.staggerMs > 0 ? Math.min(0.45, (itemIndex * base.staggerMs) / Math.max(base.durationMs, 150)) : 0;
    const pRaw = Math.max(0, Math.min(1, (rawProgress - staggerNorm) / Math.max(0.15, 1 - staggerNorm)));
    const p = base.invertOut ? (1 - pRaw) : pRaw;
    const e = evalEasing(base.easing, p);
    const inv = 1 - e;

    let tx = 0, ty = 0;
    const d = base.distancePx || 36;
    if (base.motion === 'slide' || base.motion === 'cinematic' || base.kineticMode === 'stagger_up' || base.kineticMode === 'stagger_left') {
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

    const scale = (base.scaleFrom + (base.scaleTo - base.scaleFrom) * e) / 100;
    const rotateDeg = base.rotateFrom + (base.rotateTo - base.rotateFrom) * e;
    const opacity = Math.max(0, Math.min(1, (base.opacityFrom + (base.opacityTo - base.opacityFrom) * Math.min(1, p * 1.4)) / 100));
    const blurPx = (BLUR_PX[base.blur] || 0) * Math.max(0, inv);

    let clipPath = 'none';
    if (base.maskMode === 'wipe_left') clipPath = `inset(0 ${Math.round(inv * 100)}% 0 0)`;
    else if (base.maskMode === 'wipe_right') clipPath = `inset(0 0 0 ${Math.round(inv * 100)}%)`;
    else if (base.maskMode === 'wipe_up') clipPath = `inset(${Math.round(inv * 100)}% 0 0 0)`;
    else if (base.maskMode === 'wipe_down') clipPath = `inset(0 0 ${Math.round(inv * 100)}% 0)`;
    else if (base.maskMode === 'center' || base.maskMode === 'curtain' || base.maskMode === 'split') {
      const half = Math.round(inv * 50);
      clipPath = `inset(0 ${half}% 0 ${half}%)`;
    } else if (base.maskMode === 'diagonal') {
      const pct = Math.round(e * 140);
      clipPath = `polygon(0 0, ${pct}% 0, ${Math.max(0, pct - 40)}% 100%, 0 100%)`;
    }

    let letterSpacingEm = 0;
    if (base.kineticMode === 'track_expand') letterSpacingEm = 0.24 * e - 0.04;
    else if (base.kineticMode === 'track_contract') letterSpacingEm = 0.34 * inv;

    let rgbSplitPx = 0;
    if (base.motion === 'glitch') {
      rgbSplitPx = Math.round(6 * inv * Math.sin(pRaw * Math.PI * 5));
      if (base.glitchMode === 'shake' || base.glitchMode === 'h_shift') tx += Math.round(8 * inv * Math.sin(pRaw * Math.PI * 8));
      if (base.glitchMode === 'v_shift') ty += Math.round(6 * inv * Math.cos(pRaw * Math.PI * 8));
    }

    return {
      tx: Number(tx.toFixed(2)),
      ty: Number(ty.toFixed(2)),
      scale: Number(scale.toFixed(4)),
      rotateDeg: Number(rotateDeg.toFixed(2)),
      opacity: Number(opacity.toFixed(3)),
      blurPx: Number(blurPx.toFixed(2)),
      clipPath,
      letterSpacingEm: Number(letterSpacingEm.toFixed(3)),
      rgbSplitPx,
      easingCss: EASINGS_CSS[base.easing] || EASINGS_CSS['ease-out']
    };
  }

  /**
   * Generates a CSS transform + filter string from evaluated frame state
   */
  function frameToCssStyle(frame, props) {
    const p = props || DEFAULT_PROPS;
    const parts = [`translate3d(${frame.tx}px, ${frame.ty}px, 0)`, `scale(${frame.scale})`];
    if (p.motion === 'flip') {
      const axis = (p.direction === 'left' || p.direction === 'right') ? 'rotateY' : 'rotateX';
      parts.unshift('perspective(420px)');
      parts.push(`${axis}(${frame.rotateDeg}deg)`);
    } else if (frame.rotateDeg !== 0) {
      parts.push(`rotate(${frame.rotateDeg}deg)`);
    }
    return {
      transform: parts.join(' '),
      opacity: String(frame.opacity),
      filter: frame.blurPx > 0.1 ? `blur(${frame.blurPx}px)` : 'none',
      clipPath: frame.clipPath,
      letterSpacing: frame.letterSpacingEm ? `${frame.letterSpacingEm}em` : '',
      textShadow: frame.rgbSplitPx ? `${frame.rgbSplitPx}px 0 #00E5FF, ${-frame.rgbSplitPx}px 0 #FF2A5F` : ''
    };
  }

  const GanaAnimationEngine = {
    version: '1.0.0',
    categories: ANIMATION_CATEGORIES,
    animations: ANIMATIONS_100,
    blurMap: BLUR_PX,
    easingsCss: EASINGS_CSS,
    getById(id) { return BY_ID[id] || ANIMATIONS_100[0]; },
    getByCategory(catId) {
      if (!catId || catId === 'all') return ANIMATIONS_100;
      if (catId === 'priority') return ANIMATIONS_100.filter(x => x.priority);
      return ANIMATIONS_100.filter(x => x.category === catId);
    },
    getPriorityAnimations() { return ANIMATIONS_100.filter(x => x.priority); },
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