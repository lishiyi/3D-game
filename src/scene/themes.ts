export type ThemeId = 'day' | 'dusk' | 'night';

export const THEME_ORDER: readonly ThemeId[] = ['day', 'dusk', 'night'] as const;

export interface SceneTheme {
  id: ThemeId;
  label: string;
  fullName: string;
  isDark: boolean;
  /** Synced to body background, --bg-washi sentinel, and <meta name="theme-color"> */
  bodyBg: string;
  themeColor: string;
  skyTop: string;
  skyBottom: string;
  skyGrain: number;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  keyPos: [number, number, number];
  keyIntensity: number;
  keyColor: string;
  fillPos: [number, number, number];
  fillIntensity: number;
  fillColor: string;
  basaltUpper: string;
  basaltLower: string;
  basaltTip: string;
  cloudColor: string;
  cloudOpacity: number;
  woodFrame: string;
  pondColor: string;
  pondBed: string;
  pondCurb: string;
  pondEmissive: string;
  pondEmissiveBase: number;
  pondRipple: string;
  wetSand: string;
  sandTint: string;
  mossColor: string;
  gardenStone: string;
  solidMainA: string;
  solidMainB: string;
  solidTrim: string;
  solidTopTint: string;
  solidLitSideTint: string;
  solidShadeSideTint: string;
  stairA: string;
  stairB: string;
  stairHighlight: string;
  stairRiser: string;
  litFloorFill: string;
  litFloorOpacity: number;
  litFloorBorder: string;
  contactShadowColor: string;
  contactShadowOpacity: number;
  beamCore: string;
  beamHalo: string;
  beamEdgeOutline: string;
  beamCyanAccent: string;
  beamHaloOpacity: number;
  beamEndCore: string;
  beamEndHalo: string;
  beamEndHaloOpacity: number;
  dustColor: string;
  dustOpacity: number;
  lightBridgeSlab: string;
  lightBridgeEmissive: string;
  lightBridgeEmissiveInt: number;
  lightBridgeFrame: string;
  lightBridgeDash: string;
  lightBridgeFillOpacity: number;
  shadowBridgeSlab: string;
  shadowBridgeEmissive: string;
  shadowBridgeEmissiveInt: number;
  shadowBridgeFrame: string;
  shadowBridgeDash: string;
  shadowBridgeFillOpacity: number;
  inkstoneBody: string;
  inkstoneCrown: string;
  inkstoneGroove: string;
  inkstoneEmissive: string;
  inkstoneEmissiveInt: number;
  mirrorBlockBody: string;
  mirrorBlockCrown: string;
  mirrorBlockGroove: string;
  lanternEmissiveInt: number;
  pineColors: [string, string, string];
  pineTopTint: string;
  pineBottomTint: string;
  skyVignette: string;
  skyVignetteStrength: number;
  skyCelestialColor: string;
  skyCelestialOpacity: number;
  skyMountainFar: string;
  skyMountainNear: string;
  skyMountainOpacity: number;
  ui: {
    surface: string;
    surfaceSolid: string;
    surfaceMuted: string;
    border: string;
    textPrimary: string;
    textSecondary: string;
    accent: string;
    primaryBtn: string;
    cardActive: string;
    cardIdle: string;
  };
}

export const SCENE_THEMES: Record<ThemeId, SceneTheme> = {
  day: {
    id: 'day',
    label: '白昼',
    fullName: '白昼枯山',
    isDark: false,
    bodyBg: '#EDE8DF',
    themeColor: '#EDE8DF',
    skyTop: '#F5F0E6',
    skyBottom: '#DDD5C7',
    skyGrain: 0.02,
    fogColor: '#EDE8DF',
    fogNear: 32,
    fogFar: 58,
    hemiSky: '#FFFDF8',
    hemiGround: '#BAC8D9',
    hemiIntensity: 1.06,
    keyPos: [15, 16, 4],
    keyIntensity: 0.94,
    keyColor: '#FFF4DE',
    fillPos: [-7, 8, 14],
    fillIntensity: 0.44,
    fillColor: '#BDD5EE',
    basaltUpper: '#434A54',
    basaltLower: '#353C46',
    basaltTip: '#CCD3D7',
    cloudColor: '#FFFFFF',
    cloudOpacity: 0.78,
    woodFrame: '#3E2A20',
    pondColor: '#76A7A3',
    pondBed: '#254D50',
    pondCurb: '#505A62',
    pondEmissive: '#4A7F7B',
    pondEmissiveBase: 0.09,
    pondRipple: '#ECF9F6',
    wetSand: '#C9BFA9',
    sandTint: '#E7E1D5',
    mossColor: '#4F8254',
    gardenStone: '#77807B',
    solidMainA: '#FAF7F0',
    solidMainB: '#F4F0E6',
    solidTrim: '#EFECE3',
    solidTopTint: '#FFFDF7',
    solidLitSideTint: '#FCEAD3',
    solidShadeSideTint: '#CBD9EA',
    stairA: '#C96A4D',
    stairB: '#D07255',
    stairHighlight: '#F1DFC6',
    stairRiser: '#9B4C36',
    litFloorFill: '#F6C667',
    litFloorOpacity: 0.8,
    litFloorBorder: '#B87A28',
    contactShadowColor: '#3E3830',
    contactShadowOpacity: 0.27,
    beamCore: '#FFF2B8',
    beamHalo: '#F59B1A',
    beamEdgeOutline: '#6E3A0D',
    beamCyanAccent: '#6CEAE0',
    beamHaloOpacity: 0.48,
    beamEndCore: '#FFF4C4',
    beamEndHalo: '#D9780E',
    beamEndHaloOpacity: 0.52,
    dustColor: '#FFE8A3',
    dustOpacity: 0.78,
    lightBridgeSlab: '#F6C667',
    lightBridgeEmissive: '#D99B29',
    lightBridgeEmissiveInt: 0.24,
    lightBridgeFrame: '#C5A059',
    lightBridgeDash: '#8C5A2B',
    lightBridgeFillOpacity: 0.25,
    shadowBridgeSlab: '#4B5C8F',
    shadowBridgeEmissive: '#1E2A4D',
    shadowBridgeEmissiveInt: 0.14,
    shadowBridgeFrame: '#2C3A63',
    shadowBridgeDash: '#2C3A63',
    shadowBridgeFillOpacity: 0.16,
    inkstoneBody: '#2B303A',
    inkstoneCrown: '#3B4250',
    inkstoneGroove: '#181C23',
    inkstoneEmissive: '#000000',
    inkstoneEmissiveInt: 0,
    mirrorBlockBody: '#DCE2DA',
    mirrorBlockCrown: '#ECF1EA',
    mirrorBlockGroove: '#697770',
    lanternEmissiveInt: 1.65,
    pineColors: ['#3D7A5A', '#2D6348', '#528F6D'],
    pineTopTint: '#EBF8DC',
    pineBottomTint: '#658F88',
    skyVignette: '#C8BFA9',
    skyVignetteStrength: 0.22,
    skyCelestialColor: '#F6DC9E',
    skyCelestialOpacity: 0.34,
    skyMountainFar: '#B9B2A5',
    skyMountainNear: '#9F988C',
    skyMountainOpacity: 0.16,
    ui: {
      surface: 'border-[#D8CFC2]/90 bg-[#F8F5EE]/88',
      surfaceSolid: 'border-[#D8CFC2] bg-[#F8F5EE]',
      surfaceMuted: 'bg-[#EDE8DF]',
      border: 'border-[#D8CFC2]',
      textPrimary: 'text-[#2B303A]',
      textSecondary: 'text-[#6B645A]',
      accent: 'text-[#8C5A2B]',
      primaryBtn: 'bg-[#C86D51] text-white',
      cardActive: 'border-[#C86D51] bg-[#FFF8F5]',
      cardIdle: 'border-[#D8CFC2] bg-white',
    },
  },
  dusk: {
    id: 'dusk',
    label: '暮色',
    fullName: '暮色灯影',
    isDark: true,
    bodyBg: '#4A3642',
    themeColor: '#4A3642',
    skyTop: '#453140',
    skyBottom: '#8C5844',
    skyGrain: 0.014,
    fogColor: '#4A3642',
    fogNear: 32,
    fogFar: 58,
    hemiSky: '#FBD2B5',
    hemiGround: '#6C5882',
    hemiIntensity: 1.08,
    keyPos: [16, 11, 3],
    keyIntensity: 1.02,
    keyColor: '#FFB570',
    fillPos: [-8, 8, 13],
    fillIntensity: 0.48,
    fillColor: '#9DA7DE',
    basaltUpper: '#3D323E',
    basaltLower: '#2F2633',
    basaltTip: '#8A635A',
    cloudColor: '#E8B89D',
    cloudOpacity: 0.42,
    woodFrame: '#2C1E23',
    pondColor: '#6A7B8E',
    pondBed: '#253348',
    pondCurb: '#4A4454',
    pondEmissive: '#4A435C',
    pondEmissiveBase: 0.15,
    pondRipple: '#F7D2B0',
    wetSand: '#AE8D7A',
    sandTint: '#DCBCA7',
    mossColor: '#426D4C',
    gardenStone: '#65606A',
    solidMainA: '#F1D9C9',
    solidMainB: '#E7CCB9',
    solidTrim: '#D7BCAE',
    solidTopTint: '#FFF0E2',
    solidLitSideTint: '#F7C8A6',
    solidShadeSideTint: '#A9AED6',
    stairA: '#C75E42',
    stairB: '#D26A4E',
    stairHighlight: '#EBC3A3',
    stairRiser: '#943D29',
    litFloorFill: '#FFD16B',
    litFloorOpacity: 0.84,
    litFloorBorder: '#C46F1E',
    contactShadowColor: '#1E141F',
    contactShadowOpacity: 0.31,
    beamCore: '#FFF8DF',
    beamHalo: '#FFBF52',
    beamEdgeOutline: '#B85A18',
    beamCyanAccent: '#8CE7EE',
    beamHaloOpacity: 0.44,
    beamEndCore: '#FFF6D1',
    beamEndHalo: '#FFB845',
    beamEndHaloOpacity: 0.48,
    dustColor: '#FFD982',
    dustOpacity: 0.86,
    lightBridgeSlab: '#F8C456',
    lightBridgeEmissive: '#E59220',
    lightBridgeEmissiveInt: 0.38,
    lightBridgeFrame: '#B87E36',
    lightBridgeDash: '#F5B85B',
    lightBridgeFillOpacity: 0.28,
    shadowBridgeSlab: '#5B6FA8',
    shadowBridgeEmissive: '#2E3F73',
    shadowBridgeEmissiveInt: 0.34,
    shadowBridgeFrame: '#3A4A7C',
    shadowBridgeDash: '#8DA3DF',
    shadowBridgeFillOpacity: 0.24,
    inkstoneBody: '#2A2530',
    inkstoneCrown: '#463E4F',
    inkstoneGroove: '#17141C',
    inkstoneEmissive: '#1D1824',
    inkstoneEmissiveInt: 0.12,
    mirrorBlockBody: '#D6D0C9',
    mirrorBlockCrown: '#EAE4DD',
    mirrorBlockGroove: '#5F5B66',
    lanternEmissiveInt: 2.0,
    pineColors: ['#356A54', '#275544', '#4B8267'],
    pineTopTint: '#FFE3BF',
    pineBottomTint: '#607B82',
    skyVignette: '#281B25',
    skyVignetteStrength: 0.3,
    skyCelestialColor: '#EE825E',
    skyCelestialOpacity: 0.44,
    skyMountainFar: '#5D404B',
    skyMountainNear: '#3D2A37',
    skyMountainOpacity: 0.22,
    ui: {
      surface: 'border-[#735667]/80 bg-[#3B2A34]/88',
      surfaceSolid: 'border-[#735667] bg-[#3B2A34]',
      surfaceMuted: 'bg-[#4E3946]',
      border: 'border-[#735667]',
      textPrimary: 'text-[#F8EDE6]',
      textSecondary: 'text-[#D6BEB1]',
      accent: 'text-[#F6C667]',
      primaryBtn: 'bg-[#D26A4E] text-white',
      cardActive: 'border-[#F6C667] bg-[#553C49]',
      cardIdle: 'border-[#6A4F5F] bg-[#46323E]',
    },
  },
  night: {
    id: 'night',
    label: '月夜',
    fullName: '月夜霜庭',
    isDark: true,
    bodyBg: '#192236',
    themeColor: '#192236',
    skyTop: '#141C2E',
    skyBottom: '#2B4C62',
    skyGrain: 0.012,
    fogColor: '#192236',
    fogNear: 32,
    fogFar: 58,
    hemiSky: '#CFE2FA',
    hemiGround: '#2C4B68',
    hemiIntensity: 1.08,
    keyPos: [14, 15, 4],
    keyIntensity: 0.9,
    keyColor: '#E5F1FF',
    fillPos: [-8, 9, 13],
    fillIntensity: 0.48,
    fillColor: '#69B6D1',
    basaltUpper: '#263042',
    basaltLower: '#1B2436',
    basaltTip: '#36586F',
    cloudColor: '#8FB5CF',
    cloudOpacity: 0.36,
    woodFrame: '#1D2230',
    pondColor: '#3B6678',
    pondBed: '#132D3E',
    pondCurb: '#354556',
    pondEmissive: '#244A5C',
    pondEmissiveBase: 0.22,
    pondRipple: '#B3EEF5',
    wetSand: '#748596',
    sandTint: '#9EADB9',
    mossColor: '#35665B',
    gardenStone: '#546474',
    solidMainA: '#DAE4F2',
    solidMainB: '#CFDCEB',
    solidTrim: '#B5C5D9',
    solidTopTint: '#EFF7FF',
    solidLitSideTint: '#CCE0F5',
    solidShadeSideTint: '#8BA8CC',
    stairA: '#B86454',
    stairB: '#C46F5E',
    stairHighlight: '#D4BFB2',
    stairRiser: '#824136',
    litFloorFill: '#FFE084',
    litFloorOpacity: 0.88,
    litFloorBorder: '#E59F32',
    contactShadowColor: '#0A1022',
    contactShadowOpacity: 0.34,
    beamCore: '#FFFDF0',
    beamHalo: '#FFD76E',
    beamEdgeOutline: '#8FAED4',
    beamCyanAccent: '#84EEFF',
    beamHaloOpacity: 0.5,
    beamEndCore: '#FFFBE2',
    beamEndHalo: '#FFD361',
    beamEndHaloOpacity: 0.54,
    dustColor: '#FFF0AD',
    dustOpacity: 0.9,
    lightBridgeSlab: '#F8CE6C',
    lightBridgeEmissive: '#E6A632',
    lightBridgeEmissiveInt: 0.46,
    lightBridgeFrame: '#C9963D',
    lightBridgeDash: '#FFE084',
    lightBridgeFillOpacity: 0.32,
    shadowBridgeSlab: '#6078BF',
    shadowBridgeEmissive: '#38529E',
    shadowBridgeEmissiveInt: 0.45,
    shadowBridgeFrame: '#455D9E',
    shadowBridgeDash: '#A3BCFF',
    shadowBridgeFillOpacity: 0.28,
    inkstoneBody: '#1E2636',
    inkstoneCrown: '#3B4861',
    inkstoneGroove: '#0E121B',
    inkstoneEmissive: '#1D2940',
    inkstoneEmissiveInt: 0.22,
    mirrorBlockBody: '#BDD0DA',
    mirrorBlockCrown: '#D5E6EE',
    mirrorBlockGroove: '#44586C',
    lanternEmissiveInt: 2.3,
    pineColors: ['#2C635E', '#1F4D4B', '#407E77'],
    pineTopTint: '#D2F2EE',
    pineBottomTint: '#557A85',
    skyVignette: '#0B111E',
    skyVignetteStrength: 0.34,
    skyCelestialColor: '#D6EBFF',
    skyCelestialOpacity: 0.4,
    skyMountainFar: '#1D334A',
    skyMountainNear: '#132236',
    skyMountainOpacity: 0.24,
    ui: {
      surface: 'border-[#394A6B]/85 bg-[#1B253A]/88',
      surfaceSolid: 'border-[#394A6B] bg-[#1B253A]',
      surfaceMuted: 'bg-[#25334F]',
      border: 'border-[#394A6B]',
      textPrimary: 'text-[#EEF3FA]',
      textSecondary: 'text-[#A9B8D0]',
      accent: 'text-[#FFD76E]',
      primaryBtn: 'bg-[#C86D51] text-white',
      cardActive: 'border-[#FFD76E] bg-[#283755]',
      cardIdle: 'border-[#334463] bg-[#202C44]',
    },
  },
};

export function isValidThemeId(value: unknown): value is ThemeId {
  return value === 'day' || value === 'dusk' || value === 'night';
}

export function getNextThemeId(current: ThemeId): ThemeId {
  const idx = THEME_ORDER.indexOf(current);
  return THEME_ORDER[(idx + 1) % THEME_ORDER.length]!;
}

export function getSceneTheme(id: ThemeId): SceneTheme {
  return SCENE_THEMES[id] ?? SCENE_THEMES.day;
}

/**
 * Syncs document body background, CSS --bg-washi (used by iOS status-bar sentinel),
 * and <meta name="theme-color"> so Dynamic Island and bottom safe-area match the active theme.
 */
export function applyThemeToDocument(themeId: ThemeId, doc?: Document): void {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc) return;
  const theme = getSceneTheme(themeId);
  try {
    targetDoc.documentElement?.style.setProperty('--bg-washi', theme.bodyBg);
    if (targetDoc.body) {
      targetDoc.body.style.backgroundColor = theme.bodyBg;
    }
    const meta = targetDoc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme.themeColor);
    }
  } catch {
    // Ignore restricted DOM environments
  }
}
