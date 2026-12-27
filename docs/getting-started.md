---
title: Get started
description: Install Bezelcraft and make your first mockup.
order: 1
---

# Get started

You need [Node.js](https://nodejs.org) 22.18 or newer. Nothing else is required for flat and studio scenes. The free 3D camera and page capture also need Chrome or Edge.

## Install

Bezelcraft is not on npm yet. Run it from a clone of the repository:

```powershell
npm install
```

```powershell
npm run bezelcraft -- --version
```

### Use it in your own project

`npm run bezelcraft` works inside the clone, and Bezelcraft only touches files in the folder it runs in. For your own project, build it once in the clone:

```powershell
npm run build
```

Then, in your project, install it from the clone's folder. Adjust the paths if the two folders are not next to each other:

```powershell
npm install --save-dev ../bezelcraft/packages/bezelcraft ../bezelcraft/packages/live
```

```powershell
npx bezelcraft presets
```

The rest of the documentation writes `bezelcraft` for the command. Type `npx bezelcraft` in your project, or `npm run bezelcraft --` in the clone.

## Make a mockup

Save a screenshot in your project, for example `shots/home.png`, then run:

```powershell
bezelcraft render --device phone-slim --screen shots/home.png --out mockups/home.png
```

The result has a soft studio background and a shadow. For a transparent picture, add `--preset isolated`.

If the screenshot does not have the shape of the screen, Bezelcraft crops it from the top and tells you how much was lost. It never stretches. To get the right size, ask for the device's measurements:

```powershell
bezelcraft describe phone-slim
```

or let Bezelcraft take the screenshot from a page on your computer:

```powershell
bezelcraft capture --url http://localhost:3000 --device phone-slim --out shots/home.png
```

## Choose a scene

```powershell
bezelcraft presets
```

`describe` also explains a scene: its screens, the size each one wants, and the command to type.

```powershell
bezelcraft describe trio
```

A scene with several devices names a screen for each one:

```powershell
bezelcraft render --preset trio --screen laptop=shots/desktop.png --screen tablet=shots/tablet.png --screen phone=shots/phone.png --out mockups/hero.png
```

## Render a whole folder

```powershell
bezelcraft batch --screens shots --device phone-slim --device tablet-11 --out-dir mockups/all
```

Every screenshot is placed on every device you name, one picture each. Names are checked before anything is rendered, and a damaged file does not stop the others.

## Make it again later

Add `--save-recipe mockups/hero.recipe.json` to save everything about the picture in a small file. When your design changes, replace the screenshots and run:

```powershell
bezelcraft render --recipe mockups/hero.recipe.json --out mockups/hero.png --overwrite
```

[Recipes](recipes.md) explains the file.

## Turn the camera

```powershell
bezelcraft live --device laptop-thin --screen shots/desktop.png --yaw -35 --pitch 15 --out mockups/angle.png
```

Folding devices have poses that exist only here, for example `--device phone-fold --pose book`. This uses the 3D model and your graphics driver, so two computers can produce slightly different pixels.

## Browse the gallery

The gallery shows every device from several sides, turns the 3D models, and puts your own screenshot into a device without sending it anywhere. The command it copies makes the view you see. It is not online yet. To open it from the clone, with Node.js 22.23.4 or newer:

```powershell
npm run gallery
```

![The gallery's page for the slim phone, with buttons for the view, the finish, 3D and your own screenshot](../media/readme/gallery-device.webp)
