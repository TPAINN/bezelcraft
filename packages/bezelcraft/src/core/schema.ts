import * as z from 'zod';
import { BezelError } from './errors.ts';

/**
 * The public data contracts. `scripts/catalog.mjs` exports them as JSON Schema
 * into /schemas, so this file is the only place a field is defined.
 *
 * Physical geometry is in millimetres with the origin at the top-left of the
 * body, y down. The same numbers drive the SVG frame and the Blender model.
 */

const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'use lowercase words joined by hyphens').max(48);
const semver = z.string().regex(/^\d+\.\d+\.\d+$/, 'use a full version such as 1.0.0');
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'use a six-digit hex colour such as #1c1c1e');
const mm = z.number().finite();
const mmPos = z.number().finite().positive().max(5000);
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
/** Forward-slash relative path with no traversal; checked again on disk before use. */
export const relativePath = z
  .string()
  .min(1)
  .max(512)
  // The colon rule covers drive letters, URLs of any scheme and NTFS streams.
  .refine((p) => !/^([\\/]|[^\\/]*:)/.test(p) && !p.includes('\0') && !p.split(/[\\/]/).includes('..'), {
    message: 'must be a relative path that stays inside its folder',
  });

/**
 * Screenshot path in a recipe, relative to the recipe file. It may step up with
 * `..`, because the project folder boundary is enforced on the resolved path.
 */
export const projectPath = z
  .string()
  .min(1)
  .max(512)
  .refine((p) => !/^([\\/]|[^\\/]*:)/.test(p) && !p.includes('\0'), { message: 'must be a relative path to a file in the project' });

export const CATEGORIES = ['phone', 'foldable', 'tablet', 'laptop', 'desktop', 'browser', 'watch', 'ereader', 'tv'] as const;
/**
 * measured = an unbranded device whose size, screen and edges were checked against a
 * published product. It is still not an official or exact model of that product.
 */
export const FIDELITY = ['generic', 'measured', 'approximate', 'licensed-exact'] as const;
export const STATUS = ['stable', 'beta', 'deprecated'] as const;
/** Asset licences this registry accepts. Anything else is rejected by validation. */
export const ASSET_LICENSES = ['CC0-1.0', 'CC-BY-4.0', 'MIT', 'Apache-2.0', 'OFL-1.1'] as const;

/** How gradually a corner turns: 0 is a plain arc, 1 spreads the turn over twice the radius. Most current hardware is near 0.6. */
const smoothing = z.number().min(0).max(1).optional();

export const cutoutSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('circle'), cx: mm, cy: mm, r: mmPos }),
  z.strictObject({ type: z.literal('pill'), cx: mm, cy: mm, w: mmPos, h: mmPos }),
  /** Grows out of the upper border. `r` rounds its lower corners; `camera` is how far the camera sits right of the middle. */
  z.strictObject({ type: z.literal('notch'), cx: mm, cy: mm, w: mmPos, h: mmPos, r: mmPos, camera: mm.default(0) }),
]);

export const screenSchema = z.strictObject({
  id,
  label: z.string().min(1).max(60),
  /** Active area in mm, relative to the body's top-left corner. */
  rect: z.strictObject({ x: mm, y: mm, w: mmPos, h: mmPos }),
  /** Corner radius of the active area in mm. */
  radius: z.number().min(0).max(1000),
  /** See `smoothing` on the body. */
  smoothing,
  /** Different radius for the two bottom corners, for browser windows. */
  radiusBottom: z.number().min(0).max(1000).optional(),
  /** Hardware that covers the active area. */
  cutouts: z.array(cutoutSchema).max(4).default([]),
  /** Keep-clear insets in mm for content that must not sit under hardware. */
  safeArea: z.strictObject({ top: mm, right: mm, bottom: mm, left: mm }).default({ top: 0, right: 0, bottom: 0, left: 0 }),
  /**
   * Suggested browser capture settings. These describe a sensible page viewport,
   * not the panel's native pixels and not the size of any export.
   */
  capture: z
    .strictObject({
      viewport: z.strictObject({ width: z.int().min(80).max(8192), height: z.int().min(80).max(8192) }),
      deviceScaleFactor: z.number().min(1).max(4),
      isMobile: z.boolean(),
      hasTouch: z.boolean(),
    })
    .optional(),
  /** Names in the GLB. UVs run 0..1 across the active area, u right, v up. */
  mesh: z.strictObject({ node: z.string(), material: z.string(), uv: z.literal('0-1-upright') }).optional(),
});

const button = z.strictObject({
  side: z.enum(['left', 'right', 'top', 'bottom']),
  at: mm,
  length: mmPos,
  width: mmPos.optional(),
  /** How far it stands out. 0 is a touch surface level with the side, in a shallow groove. */
  proud: z.number().min(0).max(5).optional(),
  /** Distance of the centre from the front, when it is not in the middle of the edge. */
  depth: mmPos.optional(),
});

/** Openings along one edge. `at` is the centre of the first one, from the left or top; for a laptop base, from the hinge. */
const opening = z.strictObject({
  side: z.enum(['left', 'right', 'top', 'bottom', 'back']),
  type: z.enum(['usb-c', 'usb-a', 'hdmi', 'displayport', 'jack', 'card', 'magnetic', 'hole', 'slot', 'screw', 'power', 'network', 'lightning', 'tray', 'pad', 'button', 'light', 'contact', 'lock']),
  at: mm,
  /** On the back of a display: height of the centre above the lower edge. */
  up: mmPos.optional(),
  /** On the back or underside of a display: turned by a quarter, with its long side from front to back or top to bottom. */
  upright: z.boolean().optional(),
  count: z.int().min(1).max(40).default(1),
  pitch: mmPos.optional(),
  /** Diameter of a hole or length of a slot, when it differs from the usual size. */
  size: mmPos.optional(),
  /** Height of a slot-shaped opening, when it differs from the usual size. */
  tall: mmPos.optional(),
  /** Distance of the centre from the front, when it is not in the middle of the edge. */
  depth: mmPos.optional(),
});

/** A part on a flat face: x and y are its centre, from the left and top edge of the face as someone looking at it sees it. */
const spot = { x: mm, y: mm, r: mmPos };
/** A raised camera housing. `base` is the wider outline from which its sides rise. */
const island = z.strictObject({
  x: mm, y: mm, w: mmPos, h: mmPos, r: mmPos,
  /** Height above the back. */
  rise: mmPos,
  base: z.strictObject({ x: mm, y: mm, w: mmPos, h: mmPos, r: mmPos }).optional(),
  /** Metal like the frame, or glass like the back. */
  side: z.enum(['metal', 'glass']).default('metal'),
  top: z.enum(['metal', 'glass']).default('metal'),
});
/** Exact places of everything on the back, for devices whose arrangement is known. */
const rearLayout = z.strictObject({
  islands: z.array(island).max(3).default([]),
  /** `rise` is the height of the cover glass above the back. */
  lenses: z.array(z.strictObject({ ...spot, rise: mmPos })).max(5).default([]),
  flash: z.strictObject(spot).optional(),
  dots: z.array(z.strictObject({ ...spot, type: z.enum(['mic', 'sensor', 'contact']) })).max(8).default([]),
});

/** Shape parameters by construction family. Each kind has one SVG and one Blender builder. */
export const bodySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('slab'),
    width: mmPos,
    height: mmPos,
    depth: mmPos,
    radius: z.number().min(0),
    /** Visible metal rim, measured from the front. */
    rim: z.number().min(0),
    smoothing,
    /** flat = straight sides with a chamfer, round = continuous curved sides. */
    edge: z.enum(['flat', 'round']),
    /**
     * Cross-section of the edge. The curve starts `depth` before the front or back
     * face, ends `inset` in from the side, and is fuller with a higher `power` (2 is an ellipse).
     */
    edgeCurve: z.strictObject({ inset: mmPos, depth: mmPos, power: z.number().min(1.5).max(5).default(2) }).optional(),
    /** Material of the back. */
    back: z.enum(['glass', 'metal', 'grained']).default('glass'),
    buttons: z.array(button).max(8).default([]),
    openings: z.array(opening).max(24).default([]),
    /** Earpiece. `y` is its centre, from the top; without it the slot sits just inside the rim. */
    speaker: z.strictObject({ w: mmPos, h: mmPos, y: mmPos.optional() }).optional(),
    /** Arrangement of the rear cameras. The arrangements are our own. */
    rearCamera: z.enum(['none', 'single', 'pair', 'bar', 'row', 'pill', 'stack', 'panel']).default('none'),
    /** Their size: radius of the main lens ring, height of the housing and of the lens above it, distance from the edges. */
    rearCameraSize: z.strictObject({ lens: mmPos, housing: z.number().min(0).max(10), rise: z.number().min(0).max(10), inset: mmPos }).optional(),
    /** Replaces the arrangement named by `rearCamera` with exact places. */
    rearLayout: rearLayout.optional(),
    /** Sensors behind the front glass, beside the camera. */
    frontDots: z.array(z.strictObject(spot)).max(8).default([]),
    /** A sheet of glass set into a metal back. */
    backPanel: z.strictObject({ x: mm, y: mm, w: mmPos, h: mmPos, r: mmPos }).optional(),
    /** Matte plastic front (e-readers) instead of glass. */
    front: z.enum(['glass', 'matte']).default('glass'),
    /**
     * Fold line of an open foldable, in mm from the left (vertical) or top (horizontal).
     * `angle` is how far it is open in degrees. Below 180 the body is still described
     * unfolded, and only the 3D renderers can draw it.
     */
    crease: z.strictObject({ axis: z.enum(['vertical', 'horizontal']), at: mm, angle: z.number().min(60).max(180).default(180) }).optional(),
    /** Closed foldables: a gap runs around the edge between the two halves. */
    seam: z.boolean().default(false),
    /** Closed foldables: hinge cover on one side, where the two corners are squarer. */
    spine: z.strictObject({ side: z.enum(['left', 'top']), radius: z.number().min(0.5).max(20), out: mmPos.optional() }).optional(),
    /** Round or capsule key below the screen of a classic phone. `y` is its centre, when it is not in the middle of the area. */
    key: z.strictObject({ w: mmPos, h: mmPos, y: mmPos.optional() }).optional(),
    /** A thicker strip along the right side of an e-reader, with page keys on it. `depth` is the thickness of the rest. */
    grip: z.strictObject({ width: mmPos, depth: mmPos, keys: z.array(z.strictObject({ x: mm, y: mm, w: mmPos, h: mmPos })).max(4).default([]) }).optional(),
  }),
  z.strictObject({
    kind: z.literal('laptop'),
    width: mmPos,
    /** Lid height; the base uses `deck` for its depth. */
    height: mmPos,
    lidDepth: mmPos,
    radius: z.number().min(0),
    rim: z.number().min(0),
    deck: mmPos,
    baseDepth: mmPos,
    /** Opening angle between deck and lid in degrees. Above 180 the computer stands like a tent, screen outwards. */
    hinge: z.number().min(60).max(340).refine((a) => a <= 150 || a >= 270, { message: 'use 60 to 150 for a laptop or 270 to 340 for a tent' }),
    camera: z.boolean().default(true),
    /** Rows of speaker openings beside the keyboard. */
    speakers: z.boolean().default(false),
    /** One long barrel, or two exposed ones that let the lid turn all the way round. */
    hinges: z.enum(['bar', 'pair']).default('bar'),
    smoothing,
    openings: z.array(opening).max(24).default([]),
    trackpad: z.strictObject({ w: mmPos, h: mmPos }).optional(),
    /** Width of the block of keys. */
    keys: mmPos.optional(),
    /** Air slots under the base. */
    vents: z.boolean().default(false),
    /** Four round feet with a screw near each corner, or four long ones. */
    footShape: z.enum(['long', 'round']).default('long'),
    /** Height of the row of function keys next to the other rows, from 0.5 to 1. */
    functionRow: z.number().min(0.5).max(1).default(0.62),
    /** The last key of the upper row is a fingerprint sensor. */
    fingerprint: z.boolean().default(false),
    /** Height of the rubber feet. The closed computer is as thick as base, lid and feet together. */
    feet: z.number().min(0).max(10).optional(),
  }),
  z.strictObject({
    kind: z.literal('display'),
    width: mmPos,
    height: mmPos,
    depth: mmPos,
    radius: z.number().min(0),
    rim: z.number().min(0),
    smoothing,
    /**
     * Radius of a curved screen. Width and screen are then measured along the curve, so a
     * screenshot keeps its proportions. The frame is drawn flat; the 3D model is bent.
     */
    curve: mmPos.optional(),
    /** Thickness of the panel at its edge. The housing behind it takes up the rest of `depth`. */
    panel: mmPos.optional(),
    /** What is behind the panel: a shallow shell over the whole back, or a box over its lower part. */
    housing: z.enum(['box', 'shell', 'dome', 'lower', 'none']).default('box'),
    /** A bay in the lower part of a domed back. Its ceiling holds the ports, which face the table. `x` is its left edge seen from behind. */
    bay: z.strictObject({ x: mm, w: mmPos, h: mmPos, depth: mmPos }).optional(),
    /** The panel sits in a black frame, whatever the colour of the housing. */
    blackFrame: z.boolean().default(false),
    /** The area below the screen has the colour of the body, not of the border. */
    chin: z.boolean().default(false),
    /** A camera in the upper border. */
    camera: z.boolean().default(false),
    /** Side of the square of mounting holes, or its width and height. */
    mount: z.tuple([mmPos, mmPos]).optional(),
    openings: z.array(opening).max(24).default([]),
    stand: z.strictObject({
      type: z.enum(['blade', 'column', 'feet', 'loop', 'plate', 'sheet']),
      neck: mmPos,
      drop: mmPos,
      footWidth: mmPos,
      footDepth: mmPos,
      /** Height of the lower mounting holes above the bottom edge, when they are not in the middle. */
      mountUp: mmPos.optional(),
    }),
    /** Speaker openings across the area below the screen. */
    grille: z.boolean().default(false),
    /** Add a blank keyboard and mouse to the 3D model. */
    deskSet: z.boolean().default(false),
  }),
  z.strictObject({
    kind: z.literal('watch'),
    width: mmPos,
    height: mmPos,
    depth: mmPos,
    radius: z.number().min(0),
    rim: z.number().min(0),
    strapWidth: mmPos,
    strapLength: mmPos,
    crown: z.boolean().default(true),
    /** Crown and side button: distance of the centre above the middle, radius or length, and how far the crown stands out. */
    controls: z.strictObject({ crownAt: mm, crownRadius: mmPos, crownProud: mmPos, buttonAt: mm, buttonLength: mmPos, buttonWidth: mmPos }).optional(),
    smoothing,
    edgeCurve: z.strictObject({ inset: mmPos, depth: mmPos, power: z.number().min(1.5).max(5).default(2) }).optional(),
    /** Sensor dome on the back. */
    dome: z.strictObject({ radius: mmPos, height: mmPos }).optional(),
    /** What shows in the dome: four windows inside a ring, or five lights between two polished plates. */
    sensors: z.enum(['none', 'windows', 'lights']).default('none'),
    /** Pill-shaped keys above and below the dome that let go of the strap. */
    release: z.boolean().default(false),
    openings: z.array(opening).max(24).default([]),
    /** Flat glass, or a glass dome of this height over the whole front. */
    crystal: z.number().min(0).max(8).optional(),
    strap: z.enum(['sport', 'stitched', 'flared']).default('sport'),
  }),
  z.strictObject({
    kind: z.literal('browser'),
    width: mmPos,
    height: mmPos,
    radius: z.number().min(0),
    toolbar: mmPos,
    controls: z.enum(['left', 'right', 'none']),
  }),
]);

export const finishSchema = z.strictObject({
  id,
  name: z.string().min(1).max(40),
  /** Body metal or shell colour, and its shaded and lit variants for the 2D frame. */
  body: hex,
  shade: hex,
  light: hex,
  /** Bezel or window-chrome colour around the screen. */
  bezel: hex,
  metallic: z.number().min(0).max(1),
  roughness: z.number().min(0).max(1),
  /** Accent used for straps, keycaps or toolbar controls. */
  accent: hex.optional(),
  /** Glass on the back when its colour differs from the metal around it. 3D only. */
  back: hex.optional(),
});

export const provenanceSchema = z.strictObject({
  license: z.enum(ASSET_LICENSES),
  licenseUrl: z.url(),
  author: z.string().min(1),
  sourceUrl: z.string().min(1),
  method: z.string().min(1),
  created: z.iso.date(),
  modifications: z.array(z.string()).default([]),
  upstream: z.array(z.strictObject({ name: z.string(), author: z.string(), license: z.string(), url: z.url() })).default([]),
  attributionRequired: z.boolean(),
  /** Exact credit line, required when attributionRequired is true. */
  credit: z.string().optional(),
  dimensionBasis: z.string().min(1),
});

const poseSchema = z.strictObject({
  id,
  label: z.string(),
  body: bodySchema,
  screens: z.array(screenSchema).min(1).max(3),
});

export const deviceSchema = z
  .strictObject({
    $schema: z.string().optional(),
    schemaVersion: z.literal(1),
    id,
    name: z.string().min(1).max(60),
    category: z.enum(CATEGORIES),
    version: semver,
    status: z.enum(STATUS),
    fidelity: z.enum(FIDELITY),
    summary: z.string().min(20).max(240),
    tags: z.array(id).min(1).max(12),
    orientations: z.array(z.enum(['portrait', 'landscape'])).min(1),
    /** The first pose is the default. Foldables and convertibles list several. */
    poses: z.array(poseSchema).min(1).max(3),
    finishes: z.array(finishSchema).min(1).max(6),
    warnings: z.array(z.string()).default([]),
    provenance: provenanceSchema,
  })
  .superRefine((device, ctx) => {
    if (device.provenance.attributionRequired && !device.provenance.credit) {
      ctx.addIssue({ code: 'custom', path: ['provenance', 'credit'], message: 'attribution is required, so a credit line must be given' });
    }
    if (device.provenance.license.startsWith('CC-BY') && !device.provenance.attributionRequired) {
      ctx.addIssue({ code: 'custom', path: ['provenance', 'attributionRequired'], message: 'CC BY assets require attribution' });
    }
    const unique = (items: string[], path: string) => {
      if (new Set(items).size !== items.length) ctx.addIssue({ code: 'custom', path: [path], message: `${path} ids must be unique` });
    };
    unique(device.poses.map((p) => p.id), 'poses');
    unique(device.finishes.map((f) => f.id), 'finishes');
    device.poses.forEach((pose, i) => {
      for (const screen of pose.screens) {
        const { x, y, w, h } = screen.rect;
        if (x < 0 || y < 0 || x + w > pose.body.width + 1e-6 || y + h > pose.body.height + 1e-6) {
          ctx.addIssue({ code: 'custom', path: ['poses', i, 'screens'], message: `screen "${screen.id}" extends outside the body` });
        }
        if (screen.radius > Math.min(w, h) / 2 + 1e-6) {
          ctx.addIssue({ code: 'custom', path: ['poses', i, 'screens'], message: `screen "${screen.id}" radius is larger than half its short side` });
        }
      }
    });
  });

/* ---------------------------------------------------------------- scenes */

const angle = z.number().min(-3600).max(3600);
export const backgroundSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('transparent') }),
  z.strictObject({ type: z.literal('solid'), color: hex }),
  z.strictObject({ type: z.literal('linear'), from: hex, to: hex, angle: angle.default(180) }),
  /** A lit studio backdrop: brightest at (x, y), falling off to `edge`. */
  z.strictObject({
    type: z.literal('studio'),
    center: hex,
    edge: hex,
    x: z.number().min(-1).max(2).default(0.5),
    y: z.number().min(-1).max(2).default(0.4),
    spread: z.number().min(0.1).max(4).default(0.9),
    /** Optional floor: a second tone below this height, blended over `softness`. */
    floor: z.strictObject({ color: hex, y: z.number().min(0).max(1), softness: z.number().min(0).max(1) }).optional(),
  }),
]);

export const shadowSchema = z.strictObject({
  opacity: z.number().min(0).max(1).default(0.32),
  /** Blur and offset as a fraction of the device's shorter side. */
  softness: z.number().min(0).max(1).default(0.18),
  offsetX: z.number().min(-1).max(1).default(0),
  offsetY: z.number().min(-1).max(1).default(0.1),
  color: hex.default('#0b0b0d'),
});

export const FITS = ['cover', 'contain', 'exact'] as const;
export const FOCUS = ['top', 'center', 'bottom', 'left', 'right'] as const;

const slotSchema = z.strictObject({
  id,
  label: z.string().max(60),
  categories: z.array(z.enum(CATEGORIES)).min(1),
  device: id,
  pose: id.optional(),
  finish: id.optional(),
  orientation: z.enum(['portrait', 'landscape']).optional(),
  /** Which physical screen on the device receives the screenshot. */
  screen: id.optional(),
  optional: z.boolean().default(false),
});

const placementSchema = z.strictObject({
  slot: id,
  /** Centre of the device in stage units. */
  x: z.number(),
  y: z.number(),
  /** Size of the box the device is fitted into, in stage units. */
  w: z.number().positive(),
  h: z.number().positive(),
  rotate: z.number().min(-180).max(180).default(0),
});

const layoutSchema = z.strictObject({
  stage: z.strictObject({ w: z.number().positive(), h: z.number().positive() }),
  /** Back to front. */
  place: z.array(placementSchema).min(1).max(6),
});

const presetBase = {
  $schema: z.string().optional(),
  schemaVersion: z.literal(1),
  id,
  name: z.string().min(1).max(60),
  version: semver,
  status: z.enum(STATUS),
  summary: z.string().min(20).max(240),
  tags: z.array(id).max(12).default([]),
  size: z.strictObject({ width: z.int().min(16).max(8192), height: z.int().min(16).max(8192) }),
  background: backgroundSchema,
  slots: z.array(slotSchema).min(1).max(6),
};

export const presetSchema = z.discriminatedUnion('renderer', [
  z.strictObject({
    ...presetBase,
    renderer: z.literal('flat'),
    shadow: shadowSchema.default(shadowSchema.parse({})),
    /** The layout whose stage aspect is nearest the output aspect is used. */
    layouts: z.array(layoutSchema).min(1).max(4),
    /** Where text layers go by default, in canvas fractions. */
    text: z.strictObject({ x: z.number(), y: z.number(), align: z.enum(['left', 'center', 'right']), color: hex }).optional(),
  }),
  z.strictObject({
    ...presetBase,
    renderer: z.literal('studio'),
    /** Pre-rendered plate folder in assets/plates. Camera and lighting are fixed. */
    plate: id,
    text: z.strictObject({ x: z.number(), y: z.number(), align: z.enum(['left', 'center', 'right']), color: hex }).optional(),
  }),
]);

/** Produced by the Blender pipeline next to each plate image. */
export const plateSchema = z.strictObject({
  $schema: z.string().optional(),
  schemaVersion: z.literal(1),
  id,
  version: semver,
  width: z.int().positive(),
  height: z.int().positive(),
  engine: z.string(),
  /** Straight-alpha sRGB render of everything except screen content. */
  beauty: z.record(id, z.strictObject({ file: relativePath, bytes: z.int(), sha256 })),
  /** One colour channel per screen: how much of each pixel is that screen. */
  mask: z.strictObject({ file: relativePath, bytes: z.int(), sha256 }),
  screens: z
    .array(
      z.strictObject({
        slot: id,
        device: id,
        deviceVersion: semver,
        pose: id,
        screen: id,
        orientation: z.enum(['portrait', 'landscape']),
        channel: z.enum(['r', 'g', 'b']),
        /** Exact projected corners in pixels: top-left, top-right, bottom-right, bottom-left. */
        quad: z.array(z.tuple([z.number(), z.number()])).length(4),
        aspect: z.number().positive(),
        /**
         * A folded screen is several flat strips. Each covers the screenshot from the
         * end of the one before it up to `to` (0..1), along x (left to right) or y.
         */
        bend: z
          .strictObject({
            axis: z.enum(['x', 'y']),
            strips: z.array(z.strictObject({ to: z.number().min(0).max(1), quad: z.array(z.tuple([z.number(), z.number()])).length(4) })).min(2).max(32),
          })
          .optional(),
      }),
    )
    .min(1)
    .max(3),
  camera: z.strictObject({ focalLength: z.number(), sensorWidth: z.number(), note: z.string().optional() }),
});

/* ---------------------------------------------------------------- recipe */

export const FORMATS = ['png', 'webp', 'jpeg', 'svg'] as const;

const pin = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*(@\d+(\.\d+\.\d+)?)?$/, 'use an id, id@1 or id@1.0.0');

export const recipeScreenSchema = z.strictObject({
  src: projectPath,
  fit: z.enum(FITS).default('cover'),
  focus: z.enum(FOCUS).default('top'),
  /** Fills the area around a contained screenshot. */
  background: hex.default('#000000'),
});

export const textLayerSchema = z.strictObject({
  text: z.string().min(1).max(280),
  /** Position of the first baseline in canvas fractions. */
  x: z.number().min(-1).max(2).optional(),
  y: z.number().min(-1).max(2).optional(),
  /** Cap height is roughly 0.7 of this; a fraction of the canvas height. */
  size: z.number().min(0.005).max(0.5).default(0.06),
  weight: z.enum(['regular', 'semibold']).default('semibold'),
  align: z.enum(['left', 'center', 'right']).optional(),
  color: hex.optional(),
  tracking: z.number().min(-0.1).max(0.5).default(-0.02),
  lineHeight: z.number().min(0.8).max(2).default(1.08),
  /** Wrap width as a fraction of the canvas width. */
  maxWidth: z.number().min(0.05).max(2).default(0.8),
});

const deviceUseSchema = z.strictObject({
  slot: id,
  device: pin.optional(),
  pose: id.optional(),
  finish: id.optional(),
  orientation: z.enum(['portrait', 'landscape']).optional(),
  screen: recipeScreenSchema.optional(),
});

export const cameraSchema = z.strictObject({
  /** Degrees around and above the device, and roll. */
  yaw: z.number().min(-360).max(360).default(-28),
  pitch: z.number().min(-89).max(89).default(12),
  roll: z.number().min(-180).max(180).default(0),
  focalLength: z.number().min(18).max(300).default(85),
  /** Share of the canvas the device fills. */
  fill: z.number().min(0.1).max(1.5).default(0.8),
});

export const recipeSchema = z.strictObject({
  $schema: z.string().optional(),
  recipeVersion: z.literal(1),
  /** The library version that wrote the recipe; informational. */
  generator: z.string().max(80).optional(),
  preset: pin,
  renderer: z.enum(['flat', 'studio', 'live']).optional(),
  devices: z.array(deviceUseSchema).max(6).default([]),
  background: backgroundSchema.optional(),
  shadow: shadowSchema.partial().optional(),
  /** Strength of baked screen reflections in studio plates. 0 removes them. */
  glare: z.number().min(0).max(2).default(1),
  text: z.array(textLayerSchema).max(4).default([]),
  /** Only used by the live 3D renderer. */
  camera: cameraSchema.optional(),
  output: z
    .strictObject({
      width: z.int().min(16).max(8192).optional(),
      height: z.int().min(16).max(8192).optional(),
      format: z.enum(FORMATS).optional(),
      quality: z.int().min(1).max(100).default(90),
    })
    .default({ quality: 90 }),
});

/* -------------------------------------------------------------- registry */

export const fileSchema = z.strictObject({
  role: z.enum(['frame', 'mask', 'model', 'thumbnail', 'credits']),
  path: relativePath,
  format: z.enum(['svg', 'glb', 'webp', 'png', 'txt']),
  bytes: z.int().nonnegative(),
  sha256,
  pose: id.optional(),
  finish: id.optional(),
  orientation: z.enum(['portrait', 'landscape']).optional(),
  lod: z.int().min(0).max(4).optional(),
  /** none = core glTF that opens anywhere; meshopt = smaller, needs a decoder. */
  compression: z.enum(['none', 'meshopt']).optional(),
  triangles: z.int().optional(),
  materials: z.int().optional(),
  textures: z.int().optional(),
});

export const registrySchema = z.strictObject({
  registryVersion: z.literal(1),
  release: semver,
  devices: z.array(
    z.strictObject({
      id,
      name: z.string(),
      category: z.enum(CATEGORIES),
      version: semver,
      status: z.enum(STATUS),
      fidelity: z.enum(FIDELITY),
      summary: z.string(),
      tags: z.array(z.string()),
      license: z.string(),
      attributionRequired: z.boolean(),
      orientations: z.array(z.string()),
      poses: z.array(z.string()),
      /** Poses without a flat frame: only a studio scene or the live renderer can show them. */
      only3d: z.array(z.string()),
      finishes: z.array(z.string()),
      screens: z.array(z.strictObject({ pose: id, id, aspect: z.number(), aspectLabel: z.string() })),
      renderers: z.array(z.enum(['flat', 'studio', 'live'])),
      files: z.array(fileSchema),
    }),
  ),
  presets: z.array(
    z.strictObject({
      id,
      name: z.string(),
      version: semver,
      status: z.enum(STATUS),
      renderer: z.enum(['flat', 'studio']),
      summary: z.string(),
      tags: z.array(z.string()),
      slots: z.array(z.strictObject({ id, label: z.string(), device: id, pose: id.optional(), orientation: z.enum(['portrait', 'landscape']).optional(), categories: z.array(z.string()), optional: z.boolean() })),
      size: z.strictObject({ width: z.int(), height: z.int() }),
      bytes: z.int(),
    }),
  ),
});

export type Device = z.infer<typeof deviceSchema>;
export type Pose = Device['poses'][number];
export type Body = z.infer<typeof bodySchema>;
export type Screen = z.infer<typeof screenSchema>;
export type Finish = z.infer<typeof finishSchema>;
export type Preset = z.infer<typeof presetSchema>;
export type FlatPreset = Extract<Preset, { renderer: 'flat' }>;
export type StudioPreset = Extract<Preset, { renderer: 'studio' }>;
export type Plate = z.infer<typeof plateSchema>;
export type Recipe = z.infer<typeof recipeSchema>;
export type RecipeInput = z.input<typeof recipeSchema>;
export type Background = z.infer<typeof backgroundSchema>;
export type Shadow = z.infer<typeof shadowSchema>;
export type TextLayer = z.infer<typeof textLayerSchema>;
export type Camera = z.infer<typeof cameraSchema>;
export type Registry = z.infer<typeof registrySchema>;
export type RegistryDevice = Registry['devices'][number];
export type RegistryFile = z.infer<typeof fileSchema>;
export type Orientation = 'portrait' | 'landscape';
export type Fit = (typeof FITS)[number];
export type Focus = (typeof FOCUS)[number];
export type Format = (typeof FORMATS)[number];

/** Parse with an error message that names the file and the exact field. */
export function parseWith<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = result.error.issues.slice(0, 12).map((i) => ({ path: i.path.join('.') || '(root)', message: i.message }));
  throw new BezelError('E_SCHEMA', `${what} is not valid: ${issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`, { details: issues });
}
