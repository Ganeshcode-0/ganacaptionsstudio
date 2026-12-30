# Advanced Colour Picker Integration

This module is a standalone UI component. It is intentionally not wired into studio-v2.html yet because that file is owned by the separate Studio V2 Phase 2 workstream.

## Script order

Load the existing palette catalogue first, then the picker:

~~~~html
<script src="js/color-palettes.js"></script>
<script src="js/advanced-color-picker.js"></script>
~~~~

The module exposes window.GanaAdvancedColorPicker and reuses window.GanaColorPalettes.

## Mount example

Create a host element inside the Style inspector next to the currently selected property:

~~~~html
<div id="customColorPickerHost"></div>
~~~~

~~~~js
const picker = window.GanaAdvancedColorPicker.create(
  document.getElementById('customColorPickerHost'),
  {
    value: currentStyleColor || '#F97316',
    paletteSource: window.GanaColorPalettes,
    title: 'Text colour',
    onChange: ({ hex }) => previewSelectedPropertyColor(hex),
    onCommit: ({ hex }) => commitSelectedPropertyColor(hex),
    onCancel: (hex) => restoreSelectedPropertyColor(hex)
  }
);
~~~~

The editor integration owns project state, undo history, and property-specific application. Use onChange for a live preview and onCommit to create the editor's undoable project update. Capture the pre-open value in the editor before mounting so onCancel can restore it.

Call picker.destroy() when the inspector panel is removed or switched to a different property. Do not create multiple picker instances for the same host without destroying the previous instance.

## Supported UI

- Hue ring and keyboard-adjustable hue.
- Saturation / brightness square and keyboard adjustment.
- Hue slider.
- HEX input (3- or 6-digit).
- RGB numeric inputs with validation.
- Gana palette family filter and curated palette swatches.
- Live onChange, onCommit, and onCancel callbacks.
- Gana white / orange / charcoal visual styling.

## API

- GanaAdvancedColorPicker.create(container, options)
- getValue()
- setValue(hex, { emit, commit })
- commit()
- destroy()

The module does not modify Studio V2, canonical template records, the project model, or undo history by itself. The owning editor integration must connect these callbacks to the appropriate selected style property and shared preview / export rendering contract.
