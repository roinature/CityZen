/**
 * The sky's colour in a direction, as GLSL, for the sky dome and for anything
 * that reflects the sky (the sea). One function so the horizon, the sun and the
 * clouds always match between the two.
 *
 * `skyRadiance(dir, sunDir, night, time)`: `dir` and `sunDir` are unit vectors,
 * `night` runs 0 by day to 1 by night, and `time` drifts the clouds. Returns
 * linear colour; the sun disc goes a little over 1 so it blooms.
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

  vec3 skyRadiance(vec3 dir, vec3 sunDir, float night, float time) {
    float elev = clamp(dir.y, -0.2, 1.0);

    // Day sky: crisp sunlit blue zenith fading to pale atmospheric haze at the horizon
    vec3 dayZenith = vec3(0.14, 0.38, 0.82);
    vec3 dayMid = vec3(0.42, 0.66, 0.93);
    vec3 dayHorizon = vec3(0.79, 0.87, 0.96);
    vec3 dayGround = vec3(0.28, 0.34, 0.42);

    vec3 daySky = mix(dayHorizon, dayMid, smoothstep(0.0, 0.28, elev));
    daySky = mix(daySky, dayZenith, smoothstep(0.22, 0.85, elev));
    daySky = mix(dayGround, daySky, smoothstep(-0.08, 0.02, elev));

    // Warm golden glow near the sun
    float sunDot = max(dot(dir, sunDir), 0.0);
    daySky += vec3(1.0, 0.84, 0.62) * pow(sunDot, 7.0) * 0.32 * smoothstep(-0.05, 0.15, elev);
    daySky += vec3(1.0, 0.96, 0.88) * smoothstep(0.996, 0.9995, sunDot) * 1.4;

    // Sunrise and sunset: the horizon blushes orange on the sun's side, pink and violet away from it.
    float lowSun = smoothstep(-0.14, 0.0, sunDir.y) * (1.0 - smoothstep(0.05, 0.4, sunDir.y));
    vec2 flatDir = normalize(dir.xz + vec2(1e-5));
    vec2 flatSun = normalize(sunDir.xz + vec2(1e-5));
    float facing = dot(flatDir, flatSun) * 0.5 + 0.5;
    float band = 1.0 - smoothstep(-0.02, 0.4, elev);
    vec3 dusk = mix(vec3(0.62, 0.44, 0.62), vec3(1.0, 0.5, 0.22), facing * facing);
    daySky = mix(daySky, dusk, lowSun * band * (0.35 + 0.5 * facing));

    // Soft layered clouds in the upper hemisphere
    if (elev > 0.02) {
      vec2 uv = dir.xz / (elev + 0.18) * 1.15 + vec2(time * 0.004, time * 0.002);
      float c = skyFbm(uv);
      float c2 = skyFbm(uv * 2.2 - vec2(time * 0.003, 0.0));
      float cloud = smoothstep(0.48, 0.78, c * 0.72 + c2 * 0.28);
      float horizonFade = smoothstep(0.02, 0.18, elev) * (1.0 - smoothstep(0.75, 0.98, elev) * 0.35);
      vec3 cloudLit = mix(vec3(0.84, 0.90, 0.98), vec3(1.0, 0.97, 0.92), 0.55 + 0.45 * pow(sunDot, 3.0));
      vec3 cloudShade = vec3(0.58, 0.68, 0.82);
      vec3 cloudColor = mix(cloudShade, cloudLit, smoothstep(0.45, 0.78, c));
      daySky = mix(daySky, cloudColor, cloud * horizonFade * 0.78);
    }

    // Night sky: deep navy with subtle horizon glow and crisp stars
    vec3 nightZenith = vec3(0.015, 0.025, 0.07);
    vec3 nightHorizon = vec3(0.06, 0.09, 0.19);
    vec3 nightSky = mix(nightHorizon, nightZenith, smoothstep(0.0, 0.65, elev));
    nightSky = mix(vec3(0.03, 0.04, 0.08), nightSky, smoothstep(-0.05, 0.02, elev));
    if (elev > 0.08 && night > 0.05) {
      vec2 starGrid = floor(dir.xz / (elev + 0.1) * 95.0);
      float star = step(0.992, skyHash(starGrid)) * smoothstep(0.08, 0.35, elev);
      nightSky += vec3(0.75, 0.85, 1.0) * star * 0.9;
    }

    return mix(daySky, nightSky, night);
  }
`;
