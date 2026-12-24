/**
 * The sky's colour in a direction, as GLSL, for the sky dome and for anything
 * that reflects the sky (the sea). One function so the horizon, the sun and the
 * clouds always match between the two.
 *
 * `skyRadianceWeather(dir, sunDir, night, time, cloudCover, cloudDarkness, skyDesat, lightning)`:
 * `dir` and `sunDir` are unit vectors, `night` runs 0 by day to 1 by night,
 * `time` drifts the clouds, `cloudCover` (0..1) sets cloud coverage, `cloudDarkness`
 * (0..1) darkens storm/rain cloud bellies, `skyDesat` (0..1) hazes the sky, and
 * `lightning` (0..1) adds a storm flash.
 *
 * `skyRadiance(dir, sunDir, night, time)` remains as a 4-argument wrapper for
 * callers (such as Ocean reflections) that don't pass weather uniforms yet.
 *
 * The helpers carry a `sky` prefix so the chunk can sit beside other noise code.
 */
export const SKY_GLSL = /* glsl */ `
  float skyHash(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float skyNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = skyHash(i);
    float b = skyHash(i + vec2(1.0, 0.0));
    float c = skyHash(i + vec2(0.0, 1.0));
    float d = skyHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float skyFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * skyNoise(p);
      p = p * 2.04 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  vec3 skyRadianceWeather(
    vec3 dir,
    vec3 sunDir,
    float night,
    float time,
    float cloudCover,
    float cloudDarkness,
    float skyDesat,
    float lightning
  ) {
    float elev = clamp(dir.y, -0.2, 1.0);
    float cover = clamp(cloudCover, 0.0, 1.0);
    float darkness = clamp(cloudDarkness, 0.0, 1.0);
    float desat = clamp(skyDesat, 0.0, 1.0);

    // Day sky: crisp sunlit blue zenith fading to pale atmospheric haze at the horizon
    vec3 dayZenith = vec3(0.14, 0.38, 0.82);
    vec3 dayMid = vec3(0.42, 0.66, 0.93);
    vec3 dayHorizon = vec3(0.79, 0.87, 0.96);
    vec3 dayGround = vec3(0.28, 0.34, 0.42);

    vec3 daySky = mix(dayHorizon, dayMid, smoothstep(0.0, 0.28, elev));
    daySky = mix(daySky, dayZenith, smoothstep(0.22, 0.85, elev));
    daySky = mix(dayGround, daySky, smoothstep(-0.08, 0.02, elev));

    // Weather desaturation & overcast dimming of the clear sky dome
    float skyLuma = dot(daySky, vec3(0.299, 0.587, 0.114));
    vec3 overcastTint = mix(vec3(0.68, 0.73, 0.79), vec3(0.28, 0.32, 0.39), darkness);
    daySky = mix(daySky, mix(vec3(skyLuma), overcastTint, 0.62), desat * 0.88);

    // Warm golden glow near the sun (attenuated by heavy cloud cover)
    float sunVisibility = max(0.06, 1.0 - cover * 0.88);
    float sunDot = max(dot(dir, sunDir), 0.0);
    daySky += vec3(1.0, 0.84, 0.62) * pow(sunDot, 7.0) * 0.32 * smoothstep(-0.05, 0.15, elev) * sunVisibility;
    daySky += vec3(1.0, 0.96, 0.88) * smoothstep(0.996, 0.9995, sunDot) * 1.4 * sunVisibility;

    // Sunrise and sunset: the horizon blushes orange on the sun's side, pink and violet away from it.
    float lowSun = smoothstep(-0.14, 0.0, sunDir.y) * (1.0 - smoothstep(0.05, 0.4, sunDir.y));
    vec2 flatDir = normalize(dir.xz + vec2(1e-5));
    vec2 flatSun = normalize(sunDir.xz + vec2(1e-5));
    float facing = dot(flatDir, flatSun) * 0.5 + 0.5;
    float band = 1.0 - smoothstep(-0.02, 0.4, elev);
    vec3 dusk = mix(vec3(0.62, 0.44, 0.62), vec3(1.0, 0.5, 0.22), facing * facing);
    daySky = mix(daySky, dusk, lowSun * band * (0.35 + 0.5 * facing) * (1.0 - darkness * 0.6));

    // Soft layered clouds in the upper hemisphere, driven by weather cloudCover & cloudDarkness
    float cloudMask = 0.0;
    vec3 cloudColorDay = vec3(0.92);
    if (elev > 0.01 && cover > 0.01) {
      vec2 uv = dir.xz / (elev + 0.20) * 1.12 + vec2(time * 0.0045, time * 0.0022);
      float c = skyFbm(uv);
      float c2 = skyFbm(uv * 2.15 - vec2(time * 0.0032, time * 0.0014));
      float density = c * 0.70 + c2 * 0.30;
      float lo = mix(0.66, 0.22, cover);
      float hi = mix(0.88, 0.58, cover);
      float cloud = smoothstep(lo, hi, density);
      float horizonFade = smoothstep(0.01, 0.16, elev) * (1.0 - smoothstep(0.82, 0.99, elev) * 0.18);

      vec3 brightLit = mix(vec3(0.86, 0.91, 0.99), vec3(1.0, 0.97, 0.91), 0.5 + 0.5 * pow(sunDot, 3.0));
      brightLit = mix(brightLit, vec3(1.0, 0.74, 0.54), lowSun * (0.35 + 0.45 * facing) * (1.0 - darkness * 0.5));
      vec3 darkLit = vec3(0.46, 0.50, 0.57);
      vec3 cloudLit = mix(brightLit, darkLit, darkness);

      vec3 brightShade = vec3(0.58, 0.68, 0.82);
      vec3 darkShade = vec3(0.18, 0.21, 0.27);
      vec3 cloudShade = mix(brightShade, darkShade, darkness);

      cloudColorDay = mix(cloudShade, cloudLit, smoothstep(lo, hi + 0.06, c));
      // Subtle silver lining when sun peeks behind clouds
      cloudColorDay += vec3(1.0, 0.92, 0.80) * pow(sunDot, 10.0) * (1.0 - darkness * 0.7) * 0.22 * (1.0 - cloud * 0.5);
      cloudMask = cloud * horizonFade * mix(0.72, 0.96, cover);
      daySky = mix(daySky, cloudColorDay, cloudMask);
    }

    // Night sky: deep navy with subtle horizon glow, stars (hidden behind clouds), and moonlit clouds
    vec3 nightZenith = vec3(0.015, 0.025, 0.07);
    vec3 nightHorizon = vec3(0.06, 0.09, 0.19);
    vec3 nightSky = mix(nightHorizon, nightZenith, smoothstep(0.0, 0.65, elev));
    nightSky = mix(vec3(0.03, 0.04, 0.08), nightSky, smoothstep(-0.05, 0.02, elev));
    if (elev > 0.08 && night > 0.05) {
      vec2 starGrid = floor(dir.xz / (elev + 0.1) * 95.0);
      float star = step(0.992, skyHash(starGrid)) * smoothstep(0.08, 0.35, elev);
      nightSky += vec3(0.75, 0.85, 1.0) * star * 0.9 * (1.0 - cloudMask * 0.92);
    }
    if (cloudMask > 0.01) {
      vec3 nightCloud = mix(vec3(0.08, 0.11, 0.20), vec3(0.04, 0.05, 0.09), darkness);
      nightSky = mix(nightSky, nightCloud, cloudMask * 0.85);
    }

    vec3 col = mix(daySky, nightSky, night);

    // Storm lightning flash across the sky & cloud undersides
    if (lightning > 0.001) {
      float flashMask = smoothstep(-0.02, 0.22, elev) * (0.45 + 0.55 * cloudMask);
      col += vec3(0.78, 0.86, 1.0) * lightning * flashMask * 0.95;
    }

    return col;
  }

  vec3 skyRadiance(vec3 dir, vec3 sunDir, float night, float time) {
    return skyRadianceWeather(dir, sunDir, night, time, 0.45, 0.12, 0.0, 0.0);
  }
`;
