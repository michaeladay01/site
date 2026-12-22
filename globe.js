/* globe.js
 *
 * The Earth that shares the reel frame with the starfield. Rebuilt in WebGL
 * from Animation_8_Web.mov (Eight Sleep, 2026).
 *
 * Imagery is NASA, public domain: Blue Marble Next Generation (topo and
 * bathymetry) for the day side, Earth at Night for the city lights, and a
 * MODIS composite for the cloud layer. All resampled to powers of two so
 * WebGL1 can mipmap and wrap them.
 *
 * Composition is measured from the source: the globe sits at 49.82 / 34.58
 * per cent of the frame with a radius of 12.68 per cent of its width, drawn
 * orthographically because the original shows no perspective at the limb.
 *
 * Registers itself with the piece switcher in pieces.js. Nothing runs until
 * it is mounted, and unmounting releases the GL context.
 */
(function () {
  'use strict';

  /* Every texture starts life as a 1x1 black pixel and is swapped in on load,
     so a cold first mount shows a black sphere for a beat. Fetching and
     decoding them during idle time after the page has settled means the
     Image() in loadTex resolves straight from cache and there is nothing to
     see. Deliberately not <link rel=preload>: that competes with first paint
     for a megabyte the visitor may never ask for. */
  const TEXTURES = [
    'media/earth/day_2048.jpg',
    'media/earth/night_2048.jpg',
    'media/earth/earth_specular_2048.jpg',
    'media/earth/cloud_2048.jpg'
  ];


  /* A 64x32 version of each map, inline, so there is never a frame without an
     earth on it. The four full maps are ~1.1MB; until they land the sphere
     used to be held black on purpose (see draw()), which on a cold cache or a
     slow line is simply a blank tile. These cost no request and decode in
     well under a frame, so the globe comes up lit and sharpens when the real
     maps arrive. Made from the 2048s themselves, so the colour is right and
     the swap is a change of detail, not of picture. */
  const STUBS = {
    'media/earth/day_2048.jpg': 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYyLjExLjEwMAD/2wBDAAgMDA4MDhAQEBAQEBMSExQUFBMTExMUFBQVFRUZGRkVFRUUFBUVGBgZGRscGxoaGRocHB4eHiQkIiIqKiszMz7/xACEAAEBAQEBAAAAAAAAAAAAAAAGBwQFAQEAAwEBAAAAAAAAAAAAAAAAAQQDAAIQAAEDAwIDBgQDCQEAAAAAAAECAxEEEgAhBTFhQVEGE3EiYqGBB3LBgpGxstEUk0JS0iUyEQABAwQCAQUBAAAAAAAAAAABAhEAITFREkEDMpGhgdEiYf/AABEIACAAQAMBIgACEQADEQD/2gAMAwEAAhEDEQA/AJ+2nZVNy5VVLayuAlDaVQntVz8jjyj2rZFNXpcU7Z6itVvqHuRcLezsHXIX5Ygpq5xtkskm3iOR/HHFKWfG+IuEp5lVcNFTeDULo6Vxgrtdp7GFuJaGniIKCklXXisc8I7tuO3biQikoWKMJJtUEpvcHuiAnyE+eDagOOEKCiRppOvyzVtppv5gGrKktpBtCRxM9eXbh31BUQ5SDZz8QBL0BZ8xPRbdSVSQ2XG0r/yISga9PUZVHbpOPGu6VHaFO3qgAwgtC/T8x15YYv2lKgtnVwFJCRdbz0MjhrPbnLVvKGHHE0+iUaJWYkwdU8SInhBxUd/Yt9Qf6GAaVPUlNz7vHD2w7I7qGnqezRSkrMagkEykp6csKVjHd1mYqauUm20NtqJMcRKk+n3HTDVVXVDiSpSr7tQOCR5AdcKruKrj1/hwxhBWB+qHH3JkJNp4SAo6QJ4ZpEW6Y+b7lbwskeEwj3OPJ/Ym4/DOgO4W6qgF+kSPuWY5aIzoKA5ELPmBmQkMlxz+xUT2iNPnOmclavFWtYjX4ZXT3Hr26RQ8dt1y70tAwiOqitYGvCBHzzBT9xd1dMuLpqYcyXCfyoBH6nJgISSpxU+kNbNAjTtOmmTqovSUlPI9f0zlkXEpAiD8MsQ+nlRMncGh5Mqn94ZvH0+gwNwJSf8A1LGs+2HMydEvW5czEHEjlIppNwfWQBFogwfhOmaqpLKnCllV6bQodhyvH6fMmP8AoPf0Uf7ZyazuLUMCaWp8ZR0tKA2Y+68p/HOgRs+1LNxARTxD55n/2Q==',
    'media/earth/night_2048.jpg': 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYyLjExLjEwMAD/2wBDAAgMDA4MDhAQEBAQEBMSExQUFBMTExMUFBQVFRUZGRkVFRUUFBUVGBgZGRscGxoaGRocHB4eHiQkIiIqKiszMz7/xABzAAEBAQEBAQAAAAAAAAAAAAAEAgMFAQcBAQEBAQEAAAAAAAAAAAAAAAEAAgMEEAABAwIDBwUBAQEAAAAAAAABEQIAMQMhEgRBURRhkRNxsUKhUoFi4SIRAQACAwEBAQEAAAAAAAAAAAABERJhAhNRMSH/wAARCAAgAEADARIAAhIAAxIA/9oADAMBAAIRAxEAPwD4eNRyHrBT35wxiynWb3HNVFBolekjTat1jdguUoqHniMJ0yc55uAU5ngZi0pzErV3b2qPdeVwQAUAG0N2KZ0yc45iP5CQ5ebrg1n/ACpQYovnYJNh2S4HKiU8zU9XpVf6k6DtJeY0Zi4OIVD6eRL7uKqvKo87lmY723jCQOV496/sTxFsl6tQIrUO3/ZXOwCKj1SvzN3XsttGiqFT6UxWbtiYsEbupVOkM4lxJO2M90xjAKZuLD90shh1pK2EVw794mrHnP2EraWiMqvOA6nkJHYclVO6NnCa/ULHe7O4mizYad5qgmbXnOoKt41zQw447BNOGP2HSNrzn6lYcdw39fErPntCxmke4lN0Vww+x6Qyhrz3JFjPAUIVwmztORQr+QtefySLf//Z',
    'media/earth/earth_specular_2048.jpg': 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYyLjExLjEwMAD/2wBDAAgMDA4MDhAQEBAQEBMSExQUFBMTExMUFBQVFRUZGRkVFRUUFBUVGBgZGRscGxoaGRocHB4eHiQkIiIqKiszMz7/xABzAAEBAAMBAQEAAAAAAAAAAAAHBgUDAgQACAEBAAAAAAAAAAAAAAAAAAAAABAAAgECBAQEBAMJAQEAAAAAAQIDBBEhAAUSBhMxIhRhgUEHQjKhI1GRgpKxlHHTFzNDVVIRAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAgAEADASIAAhEAAxEA/9oADAMBAAIRAxEAPwBTrKjXEmApaOjmj5YLM87IS98VXtPoSLeeSeo411KOplp54VpHB2NGb3jP/wBB9pLC2OAx+XP6EyXcRcIQatUx1kd1k3L4hA2znxqLYMQwWQAAA2sR1yGBp6qXUjPRU2p1PiREHhqFeoWMytjy5Q6sFUfSO2Nr3wvm10jT6/SIpJq/UJ64lLsp3ssVuvLXuZ/M9tgOmfPpFRo+kONLWRYKk2Zo5WJlZpMQjyldjMBYKFbEWsM7uL3rRpEq0UDTvIyRuFQuyxm92VBck3AHQ2vfISVdx1HTVL8iOOpiBYWWVmYhAPxBtXlqrE+5JwvmYm+Ild3iKkijJvbmM729AE6fc5g5tWr+6krAI2CtG7mAJUoD0VmUK+0YXU/L6Zun4FrKqCkqOf8Ai1DoJla7CKJlwe5VHJFhdSOp64XyGKg+IGswk8wU04J6MhBHkCjA/rfK9QajxJVJExo9PKyoJFk50qgKbfVZH7sfp64HMVw5wotFXyPWSRS7HeOKMBG3hSp8QO4suxrAjbcE4m2XpEWNQq4Aev3OJyGzP2Y6u4o0ihiErVUcwJsBTskzX8wrYf1NhmWb4iaMAbJWMfy5SC/6y5CR4q0F6/iCKKhV+bURJLUt/wA4huKCQn5cF6XxIwxy7afSeBpIKbe0vKjVDI5JZyBixuScT7Xw6ZPKXjDRpp3qOymDRKJJJWHOcoTsjESFjYbmN757rePtHpW2xGarP5xKAn70hX7A5DHahwxV1nE8daoVaa0UryDZ/siGEZXqxZlUk2tt975Xog4jQSMGcKNzAWBa2JA9gT0GRNviVS27aCcnzkQfwDZ8S/EsbW3acd3y2n7f2iYrj0BvkEjXo9RVUOlUlPJUSlg80mwcpbDGzkBt3TG/tgc8cNz1ngG8fTCjkimkS2O1he4KqWawudosSDa69cmX+TJf/OT+YP8AazT6Px3TalNyqmGKiAG7myVCbLjoBuRDfIf/2Q==',
    'media/earth/cloud_2048.jpg': 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYyLjExLjEwMAD/2wBDAAgMDA4MDhAQEBAQEBMSExQUFBMTExMUFBQVFRUZGRkVFRUUFBUVGBgZGRscGxoaGRocHB4eHiQkIiIqKiszMz7/xABqAAEBAQEBAAAAAAAAAAAAAAAGBwUDBAEBAAAAAAAAAAAAAAAAAAAAABAAAgIBAwIFAwIHAQEAAAAAAQIDERIhAAQxYSJRE0EFFDIjUoEkFnGRgmOhYlMRAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAgAEADARIAAhIAAxIA/9oADAMBAAIRAxEAPwDM/h8VR557ZTaZgKxXroKavI3e5/A00FchkDKBiWLqO1BT7jsOuuwBWU4cKys2n/xPqyM76XoheyPM2AdkOS31EgcRdySxc0Oml1XYbAPbHHxg7eozIR4h6ruqkdQAA1gnp13y5Dcl1zcx4pSo6whWYA3oQNCO+vfYBtBIIpFkcvAuIYpGxkB9/G0jDE+xA6bNpFOWSFSjF6OLsuB99SCb8zrewBVLy+BZEEXqk0fUlUCMX7EM9k+VAdtkx8Ry/UIuJQGILZ+C6ug1VqPtHXXYA1h5XxRpRBFNN7R/kWyf9gZge4IoAbMfEx+knJfGSQ44Yx6FlJ1xajQ8yPbYAr9Xiu9Q8JAyN4mgkYtr0CYauRep6bw5VjiMogj+m9JVZzWcmbMAAHbUKoN+Gj5DYBuDkyTsVghkmAFl52ZcfYjECzXnfXZlpeWkOK8lxlk7AeG2Y6H1OpVwPMWb02Ack40csbPKjIMxGHRdUarsrahkIu+lVtQsfLDMhheNWPi/OIyb97EbDrqQoW9gBeKBoGchC4DUGYEWv6lW6/7tg31ceMUUELZKNAkslGtcpPTIP9tgBX5VmlcRK065KpEWLCN2FkkC9KHY671Jopo1RTxZmw1yqTwG9QgEakCz0vXYBkTfHrFFHKuQV480LCmR0PiRq6/+WHXbrhR8vnkFoEjAN/ldgD/iVDAdtf6bAJ9DxWLs5lNiHMKMjkOhLURQCm9dNd2dPhMnym+nPhpSjOCB+ksxOS9iP22ASCFWiAdcnRCW8OuIP6h9yjzI8Pfdg/l/jmWORgM0q2jkREahRBSiaYfdsAjn0nI5TO/HkC3ZwMn3MNcVskk+Qb3992KT4BXvExIASyoAxUEm7urvTz2ARpVn/GvIjItdHZcaroMbxdb60Af33RPkvh5OPGhjRpXyyIiBUZaDIXop89ddgH//2Q=='
  };

  /* Decoded once, at parse, off a data URL: no network, so by the time any
     globe mounts these are ready to upload in the same turn. */
  const stubImg = Object.create(null);
  Object.keys(STUBS).forEach(function (url) {
    var i = new Image();
    i.src = STUBS[url];
    if (i.decode) i.decode().catch(function () {});
    stubImg[url] = i;
  });

  /* url -> Image, kept for the life of the page. Holding the decoded images
     is what lets a remount upload them synchronously; a cache hit alone is
     not enough, because new Image() + onload still costs at least a frame and
     the sphere draws black in the gap. */
  const warmed = Object.create(null);

  function imageFor(url) {
    let img = warmed[url];
    if (!img) {
      img = new Image();
      img.src = url;
      if (img.decode) img.decode().catch(function () {});
      warmed[url] = img;
    }
    return img;
  }

  function warm() { TEXTURES.forEach(imageFor); }

  /* Start the four maps NOW, at parse. This used to wait for window load and
     then up to another 3s of idle time, which meant that on a cold cache the
     globe always mounted before its images had even been requested: it drew
     the 1x1 black placeholder and stayed a dark sphere. Warm is idempotent
     and the four files are ~1.1MB, so there is nothing to defer. */
  warm();

  function mount(root) {
    warm();                   /* no-op once warmed; covers an early click */
    const canvas = root.querySelector('canvas.globe-canvas');
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false });
    if (!gl) return function () {};

    // ---------- geometry: UV sphere ----------
    function sphere(seg, rings) {
      const pos = [], uv = [], idx = [];
      for (let y = 0; y <= rings; y++) {
        const v = y / rings, phi = v * Math.PI;
        for (let x = 0; x <= seg; x++) {
          const u = x / seg, theta = u * Math.PI * 2;
          pos.push(
            -Math.sin(phi) * Math.cos(theta),
             Math.cos(phi),
             Math.sin(phi) * Math.sin(theta)
          );
          uv.push(u, v);
        }
      }
      for (let y = 0; y < rings; y++) {
        for (let x = 0; x < seg; x++) {
          const a = y * (seg + 1) + x, b = a + seg + 1;
          idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
      return { pos: new Float32Array(pos), uv: new Float32Array(uv), idx: new Uint16Array(idx) };
    }

    const VERT = `
      attribute vec3 aPos;
      attribute vec2 aUV;
      uniform mat4 uProj, uView, uModel;
      varying vec2 vUV;
      varying vec3 vN, vWorld;
      void main() {
        vUV = aUV;
        vec4 w = uModel * vec4(aPos, 1.0);
        vWorld = w.xyz;
        vN = normalize(mat3(uModel) * aPos);
        gl_Position = uProj * uView * w;
      }
    `;

    // The lighting model: Lambert day, a soft terminator, night lights that
    // only appear where the sun has actually set, ocean-only specular from the
    // specular map, normal-mapped relief, and a Fresnel atmosphere.
    const FRAG = `
      precision highp float;
      varying vec2 vUV;
      varying vec3 vN, vWorld;
      uniform sampler2D uDay, uNight, uSpec, uCloud;
      uniform vec3 uSun, uEye;
      uniform float uCloudOff;

      vec3 toLinear(vec3 c){ return pow(c, vec3(2.2)); }
      vec3 toSRGB(vec3 c){ return pow(c, vec3(1.0/2.2)); }

      void main() {
        vec3 N = normalize(vN);
        vec3 L = normalize(uSun);
        vec3 V = normalize(uEye - vWorld);

        // The normal map was dropped to keep the payload down: at this frame
        // size its relief was not legible, and the terminator reads from the
        // sphere normal alone.
        float ndl = dot(N, L);

        // a real terminator is soft because the sun is a disc, not a point
        float day = smoothstep(-0.085, 0.20, ndl);

        vec3 dayCol = toLinear(texture2D(uDay, vUV).rgb);

        // The Blue Marble topo+bathy product renders the sea floor, so open
        // ocean sits around RGB(5,13,36) - almost black once graded. The
        // specular map doubles as an ocean mask, so lift and tint just the
        // water back to a readable navy and leave the land alone.
        // Ocean lift. The Blue Marble topo+bathy product renders the sea
        // floor, so open water sits near RGB(5,13,36) - almost black. This
        // lifts it back to a readable navy. WATER_LIFT is the single dial:
        //   2.35  shelves at (43,160,192) - the loud version
        //   1.80  shelves at (37,142,170) - calmer, still clearly water
        //   1.55  shelves at (34,132,159) - quiet
        //   NASA's own value is (26,108,130), for reference.
        // WATER_DESAT pulls the shallow turquoise toward the deep blue so the
        // shelves stop reading as a separate colour.
        const float WATER_LIFT  = 1.00;
        const float WATER_DESAT = 0.22;

        float oceanMask = texture2D(uSpec, vUV).r;   // measured: white = ocean
        vec3 water = dayCol * WATER_LIFT + vec3(0.004, 0.012, 0.032);
        float wlum = dot(water, vec3(0.2126, 0.7152, 0.0722));
        water = mix(water, vec3(wlum) * vec3(0.72, 0.86, 1.18), WATER_DESAT);
        dayCol = mix(dayCol, water, oceanMask * 0.88);
        vec3 nightCol = toLinear(texture2D(uNight, vUV).rgb);

        // ocean specular, masked so land does not shine
        float ocean = texture2D(uSpec, vUV).r;       // was inverted: the sun was glinting off deserts
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 64.0) * ocean * 0.45 * day;

        // The Blue Marble topo/bathy map is cloud-free, so this is a genuine
        // cloud layer: it is lit separately, casts a little shade on the
        // surface, and drifts slightly faster than the ground.
        vec2 cuv = vec2(vUV.x + uCloudOff, vUV.y);   // no fract(): it causes a mip seam
        float craw = texture2D(uCloud, cuv).r;
        float cloud = smoothstep(0.04, 0.92, craw);   // softer ramp, fewer hard edges

        // lift, then restore contrast and a little saturation. Straight
        // multiplication alone turns the oceans into flat blue.
        // Graded against the source frame: darker overall, deeper navy in the
        // oceans, contrast held in the cloud tops rather than the midtones.
        // Graded to the source: its globe averages RGB(73,74,78) with 57% of
        // pixels below mid-grey. It is a low-key image with bright cloud tops,
        // not an evenly lit one.
        vec3 lit3 = dayCol * day * 0.86;
        lit3 = pow(lit3, vec3(1.04));                  // only a light crush
        float lum = dot(lit3, vec3(0.2126, 0.7152, 0.0722));
        lit3 = mix(vec3(lum), lit3, 1.06);             // only a little saturation
        lit3 *= vec3(0.95, 0.97, 1.03);                // nearly neutral, as measured
        vec3 col = lit3;
        col += vec3(1.0, 0.95, 0.88) * spec;

        // night side: city lights, fading in only after sunset
        float night = smoothstep(0.02, -0.22, ndl);
        // city lights: lifted, and no longer crushed by the ocean grade, which
        // was swallowing them on the night limb
        vec3 lights = nightCol * vec3(1.0, 0.84, 0.58);
        lights *= smoothstep(0.06, 0.30, dot(nightCol, vec3(0.333)));  // kill the haze floor
        col += lights * night * 3.4 * (1.0 - cloud * 0.5);

        // clouds: lit on the day side, faintly visible over city lights
        // cloud shadow on the surface, offset slightly toward the sun
        vec2 shuv = vec2(vUV.x + uCloudOff - 0.004, vUV.y);
        float shadow = smoothstep(0.04, 0.92, texture2D(uCloud, shuv).r);
        col *= 1.0 - shadow * 0.18 * day;

        // the clouds themselves: bright on the day side, picking up a little
        // warmth near the terminator
        float warm = smoothstep(0.35, -0.02, ndl);
        vec3 cloudLit = mix(vec3(1.0), vec3(1.0, 0.82, 0.66), warm * 0.55);
        col = mix(col, cloudLit * (day * 0.82), cloud * day * 0.85);

        // atmosphere: Fresnel rim, warmer where the sun grazes the limb
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        float limbSun = smoothstep(0.0, 0.85, ndl);
        // near-neutral, very slightly cool - matching the source's white haze
        vec3 atmo = vec3(0.62, 0.70, 0.84);
        col += atmo * fres * limbSun * 0.22;

        // a touch of ambient so the dark limb is not pure black
        col += dayCol * 0.008;

        gl_FragColor = vec4(toSRGB(col), 1.0);
      }
    `;

    // ---------- atmosphere shell ----------
    /* Atmosphere.

       The previous version was a second sphere scaled slightly larger, drawn
       additively. That geometry has its own silhouette, so its edge showed as
       a hard grey ring - no amount of tuning the colour removes an edge.

       This draws the glow in screen space instead. The projection is
       orthographic and the globe is a known circle, so the distance from the
       centre is exact, and the falloff can reach zero smoothly with nothing
       to clip against. */
    const GLOW_VERT = `
      attribute vec2 aPos;
      varying vec2 vNdc;
      void main() { vNdc = aPos; gl_Position = vec4(aPos, 0.0, 1.0); }
    `;

    const GLOW_FRAG = `
      precision highp float;
      varying vec2 vNdc;
      uniform vec2  uCentre;     // globe centre in NDC
      uniform float uRadius;     // globe radius in NDC x
      uniform float uAspect;
      uniform vec2  uSunDir;     // sun direction projected to screen, normalised

      void main() {
        vec2 d = vNdc - uCentre;
        d.y /= uAspect;                       // back to a circular space
        float r = length(d) / uRadius;        // 1.0 exactly at the limb

        // No discard: a hard cutoff at the limb leaves a gap against the
        // planet's antialiased edge, which reads as a stepped line. Instead the
        // band fades in across the limb and out into space.
        float t = clamp((r - 1.0) / 0.085, 0.0, 1.0);
        float a = pow(1.0 - t, 2.6) * (1.0 - smoothstep(0.6, 1.0, t));
        a *= smoothstep(0.985, 1.004, r);     // nothing over the planet itself

        // brighter where the sun grazes the limb, nothing on the night side
        float side = dot(normalize(d + 1e-6), uSunDir);
        float lit = smoothstep(-0.15, 0.9, side);      // nothing on the night side

        // Rayleigh-ish: slightly blue at depth, neutral where it is brightest
        vec3 c = mix(vec3(0.34, 0.46, 0.72), vec3(0.74, 0.82, 0.95), lit);

        gl_FragColor = vec4(c * a * lit * 0.34, 1.0);
      }
    `;

    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
      return s;
    }
    function program(vs, fs) {
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(p)); return null; }
      return p;
    }

    const progEarth = program(VERT, FRAG);
    const progGlow  = program(GLOW_VERT, GLOW_FRAG);
    if (!progEarth || !progGlow) return;

    const geo = sphere(320, 192);   // the limb is a silhouette: it needs the segments
    const bufPos = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufPos); gl.bufferData(gl.ARRAY_BUFFER, geo.pos, gl.STATIC_DRAW);
    const bufUV  = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufUV);  gl.bufferData(gl.ARRAY_BUFFER, geo.uv,  gl.STATIC_DRAW);
    const bufQuad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bufQuad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);

    const bufIdx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.idx, gl.STATIC_DRAW);

    let stubUp = 0;           /* stub maps standing: draw as soon as all four are */
    const full = Object.create(null);   /* url -> the real map has landed */

    function loadTex(url, unit, wrapRepeat) {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0,0,0,255]));
      /* ...replaced at once by the inline 64x32, so black is only ever the
         state between these two lines. */
      var stub = stubImg[url];
      if (stub && stub.complete && stub.naturalWidth) { upload(stub); stubUp++; }
      else if (stub) stub.addEventListener('load', function () {
        /* Only if the real map has not already beaten it. */
        if (!full[url]) { upload(stub); stubUp++; repaint(); }
      }, { once: true });

      function upload(img) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapRepeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.generateMipmap(gl.TEXTURE_2D);
      }

      const img = imageFor(url);

      /* Already decoded: upload now, in this same turn, so the very first
         frame drawn is a textured one. This is the whole fix. */
      if (img.complete && img.naturalWidth) { upload(img); full[url] = true; return t; }

      /* The loop parks itself whenever the canvas is off screen, so a texture
         that lands while it is parked would never be drawn: the canvas keeps
         the frame it has until something else wakes it. Paint one frame on
         arrival so the sphere is correct whether or not it is being watched.
         Nothing waits on these any more: the stub is already standing, so the
         full map is an upgrade that can take as long as the line needs. */
      img.addEventListener('load', function () { upload(img); full[url] = true; repaint(); }, { once: true });
      img.addEventListener('error', function () {
        /* One retry, cache-busted. Without it a single dropped request leaves
           this texture black for the life of the page. */
        if (!img.__retried) {
          img.__retried = true;
          var again = new Image();
          again.addEventListener('load', function () { upload(again); full[url] = true; repaint(); }, { once: true });
          again.src = url + (url.indexOf('?') < 0 ? '?' : '&') + 'retry=1';
        }
      }, { once: true });
      return t;
    }

    /* NASA imagery, public domain:
         day   - Blue Marble Next Generation, topo+bathy, Dec 2004,
                 5400x2700 resampled to 4096x2048 (power of two, so WebGL1 can
                 mipmap and wrap it)
         night - Earth at Night (city lights), 2400x1200 -> 2048x1024
         cloud - MODIS combined cloud composite, 2048x1024
       The day map is cloud-free, so the cloud layer is a real separate layer
       here and can carry its own lighting and drift. */
    loadTex(TEXTURES[0], 0, true);
    loadTex(TEXTURES[1], 1, true);
    loadTex(TEXTURES[2], 2, true);
    loadTex(TEXTURES[3], 4, true);

    // ---------- matrices ----------
    /* The reference is shot on a very long lens - the limb shows no perspective
       convergence - so this is orthographic. Solved from the measurements:
       globe radius 12.68% of frame width, centre at 49.82% / 34.58%.
       With a unit sphere, half-width = 1 / (2 * 0.1268). */
    function ortho(halfW, aspect, cx, cy, near, far) {
      const halfH = halfW / aspect, nf = 1 / (far - near);
      return new Float32Array([
        1/halfW, 0, 0, 0,
        0, 1/halfH, 0, 0,
        0, 0, -2*nf, 0,
        -cx/halfW, -cy/halfH, -(far+near)*nf, 1
      ]);
    }
    function lookAt(eye, at, up) {
      const z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x);
      return new Float32Array([
        x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0,
        -dot(x,eye), -dot(y,eye), -dot(z,eye), 1
      ]);
    }
    const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
    const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
    const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
    const norm=a=>{const l=Math.hypot(...a);return [a[0]/l,a[1]/l,a[2]/l];};

    function modelMatrix(spinY, tiltZ, scale) {
      const cy=Math.cos(spinY), sy=Math.sin(spinY);
      const cz=Math.cos(tiltZ), sz=Math.sin(tiltZ);
      // Rz * Ry, then uniform scale
      return new Float32Array([
        cz*cy*scale,  sz*cy*scale, -sy*scale, 0,
        -sz*scale,    cz*scale,     0,        0,
        cz*sy*scale,  sz*sy*scale,  cy*scale, 0,
        0, 0, 0, 1
      ]);
    }

    const EYE = [0, 0, 3.0];
    let t0 = performance.now();
    let raf = 0;

    /* The reel says where to join this piece, so a shot can start part way
       into the animation instead of wherever the clock happened to be. Both
       this and start() rebase, because they can arrive in either order. */
    var cueAt = null;
    function rebase() { t0 = performance.now() - (cueAt || 0); }
    function onCue(e) {
      cueAt = (e && e.detail && typeof e.detail.at === 'number') ? e.detail.at : 0;
      rebase();
    }
    root.addEventListener('piece:cue', onCue);
    let stopped = false;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (!w || !h) return false;          /* hidden: keep the buffer we have */
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, canvas.width, canvas.height);
      return true;
    }

    function draw(now) {
      if (!resize()) {                     /* nothing to draw into yet */
        if (!stopped && !paused) raf = requestAnimationFrame(draw);
        return;
      }

      /* The only thing worth waiting for now is the four inline stubs, which
         come off data URLs and so are a decode, not a fetch - a frame at the
         very most, and usually none. Waiting on the full maps instead, as
         this used to, meant the tile was blank for as long as 1.1MB takes,
         which on a cold cache is plainly a bug and not a transition.
         t0 is rebased so the animation still starts from zero. */
      if (stubUp < 4) {
        t0 = now;
        if (!stopped) raf = requestAnimationFrame(draw);
        return;
      }

      const t = (now - t0) / 1000;

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);

      const aspect = canvas.width / canvas.height;
      // Two framings. "source" reproduces the original: a small globe high in
      // the frame with the copy beneath it. "wide" is the alternative: a much
      // larger globe held to the left, leaving the right side open.
      const wide = !!root.querySelector('[data-layout="wide"]') || root.getAttribute('data-layout') === 'wide';
      const R = wide ? 0.345 : 0.1268;        // radius as a fraction of width
      const cxFrac = wide ? 0.305 : 0.4982;   // centre, fraction of width
      const cyFrac = wide ? 0.520 : 0.3458;   // centre, fraction of height
      const halfW = 1 / (2 * R);
      const ndcY = 1 - 2 * cyFrac;
      const ndcX = 2 * cxFrac - 1;
      const halfH = halfW / aspect;
      const proj = ortho(halfW, aspect, -ndcX * halfW, -ndcY * halfH, -50, 50);
      const view = lookAt(EYE, [0, 0, 0], [0, 1, 0]);

      // The source frame has roughly 10E facing camera (Africa and Europe).
      // At spin 0 this sphere shows 90W, so offset by 100 degrees.
      // Start angle chosen so that at t=2s - the moment the button taps -
      // the Americas are facing camera with the terminator across South
      // America, which is where the city lights read.
      const SPIN0 = 0.2793;
      // 0.0524 rad/s = 3 deg/s: one turn every two minutes. Slow, but the
      // Earth is now clearly the thing that is moving.
      const spin = SPIN0 - t * 0.0524;
      const model = modelMatrix(spin, 0.409, 1.0);   // 23.4 degree axial tilt
      const sun = norm([-0.52, 0.13, 0.50]);   // thin night sliver on the right, as the source has

      // --- earth ---
      gl.useProgram(progEarth);
      bindGeo(progEarth);
      setMat(progEarth, 'uProj', proj); setMat(progEarth, 'uView', view); setMat(progEarth, 'uModel', model);
      gl.uniform3fv(gl.getUniformLocation(progEarth, 'uSun'), sun);
      gl.uniform3fv(gl.getUniformLocation(progEarth, 'uEye'), EYE);
      gl.uniform1f(gl.getUniformLocation(progEarth, 'uCloudOff'), t * 0.00022);
      // 0.08 deg/s relative to the ground, not 1.26: clouds drift, they do not slide
      // texture units: day 0, night 1, spec 2, cloud 4 (3 was the normal map)
      [['uDay',0],['uNight',1],['uSpec',2],['uCloud',4]].forEach(([n, u]) =>
        gl.uniform1i(gl.getUniformLocation(progEarth, n), u));
      gl.disable(gl.BLEND);
      gl.drawElements(gl.TRIANGLES, geo.idx.length, gl.UNSIGNED_SHORT, 0);

      // --- atmosphere: screen-space, no geometry edge ---
      gl.useProgram(progGlow);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufQuad);
      const gp = gl.getAttribLocation(progGlow, 'aPos');
      gl.enableVertexAttribArray(gp);
      gl.vertexAttribPointer(gp, 2, gl.FLOAT, false, 0, 0);

      gl.uniform2f(gl.getUniformLocation(progGlow, 'uCentre'), ndcX, ndcY);
      gl.uniform1f(gl.getUniformLocation(progGlow, 'uRadius'), 2.0 * R);
      gl.uniform1f(gl.getUniformLocation(progGlow, 'uAspect'), aspect);
      // the sun direction as seen on screen
      const sl = Math.hypot(sun[0], sun[1]) || 1;
      gl.uniform2f(gl.getUniformLocation(progGlow, 'uSunDir'), sun[0] / sl, sun[1] / sl);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);

      if (!stopped && !paused) raf = requestAnimationFrame(draw);
    }

    function bindGeo(p) {
      const ap = gl.getAttribLocation(p, 'aPos'), au = gl.getAttribLocation(p, 'aUV');
      gl.bindBuffer(gl.ARRAY_BUFFER, bufPos); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufUV);  gl.enableVertexAttribArray(au); gl.vertexAttribPointer(au, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufIdx);
    }
    function setMat(p, name, m) { gl.uniformMatrix4fv(gl.getUniformLocation(p, name), false, m); }

    raf = requestAnimationFrame(draw);

    /* The switcher keeps pieces mounted so switching is instant, which means
       this has to park itself when it is not the one on screen. Hidden by the
       switcher, scrolled away, or a background tab: all stop the loop. */
    let paused = false;

    function resume() {
      if (!paused || stopped) return;
      paused = false;
      raf = requestAnimationFrame(draw);
    }
    function pause() {
      if (paused) return;
      paused = true;
      cancelAnimationFrame(raf);
    }
    /* One frame, now, without restarting the loop: for a texture that lands
       while the loop is parked. A function declaration, so loadTex can call
       it before this line is reached. */
    function repaint() {
      if (stopped) return;
      if (paused) requestAnimationFrame(function () { if (paused && !stopped) draw(performance.now()); });
    }

    let io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting && !document.hidden) resume();
        else pause();
      }, { threshold: 0 });
      io.observe(canvas);
    }

    function onVisibility() {
      if (document.hidden) pause();
      else if (canvas.offsetParent !== null) resume();
    }

    /* The switcher fires a resize after it shows a piece. Observers alone are
       not dependable enough to restart on: a piece built while hidden has
       never had a size, and may still be parked. */
    function onResize() {
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      resume();
    }

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', onResize);

    // Teardown. Only called if a piece is genuinely discarded.
    return function stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
      gl.deleteBuffer(bufPos); gl.deleteBuffer(bufUV);
      gl.deleteBuffer(bufIdx); gl.deleteBuffer(bufQuad);
      gl.deleteProgram(progEarth); gl.deleteProgram(progGlow);
      // NOTE: do not call loseContext() here. A lost context cannot be
      // reused, so remounting this piece would give a dead canvas. Stopping
      // the frame loop is enough - an idle context costs nothing.
    };
  }

  window.Pieces = window.Pieces || {};
  // Same code, two framings. The layout is read off the scene element.
  window.Pieces.globe = { mount: mount };
  window.Pieces['globe-wide'] = { mount: mount };
})();
