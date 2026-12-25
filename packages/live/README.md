# bezelcraft-live

Two things for [bezelcraft](https://www.npmjs.com/package/bezelcraft) that need a browser: 3D mockups from any angle, and screenshots of a page at a device's exact size. It uses the Chrome or Edge you already have and downloads none.

```sh
npx bezelcraft capture --url http://localhost:3000 --device laptop-thin --out shots/home.png
npx bezelcraft live --device laptop-thin --screen shots/home.png --yaw -35 --pitch 15 --out mockups/angle.png
```

Capture opens only addresses on this computer unless you name another site with `--allow-origin`.

`bezelcraft-live/stage` is the three.js scene on its own, for use in a web page. MIT licence.
