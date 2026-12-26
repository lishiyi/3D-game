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
  woodFrame: string;
  pondColor: string;
  pondBed: string;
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
  stairA: string;
  stairB: string;
  litFloorFill: string;
  litFloorOpacity: number;
  litFloorBorder: string;
  contactShadowColor: string;
  contactShadowOpacity: number;
  beamCore: string;
  beamHalo: string;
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
  lanternEmissiveInt: number;
  pineColors: [string, string, string];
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
    skyTop: '#F3EEE4',
    skyBottom: '#DCD4C7',
    skyGrain: 0.022,
    fogColor: '#EDE8DF',
    fogNear: 30,
    fogFar: 56,
    hemiSky: '#FFFDF8',
    hemiGround: '#D7CFC2',
    hemiIntensity: 1.18,
    keyPos: [9, 17, 11],
    keyIntensity: 0.82,
    keyColor: '#FFF7E8',
    fillPos: [-8, 9, -7],
    fillIntensity: 0.28,
    fillColor: '#EEF3F7',
    basaltUpper: '#3A3D42',
    basaltLower: '#2D3035',
    woodFrame: '#3E2A20',
    pondColor: '#7BA7A3',
    pondBed: '#2C5152',
    pondEmissive: '#4C7D79',
    pondEmissiveBase: 0.08,
    pondRipple: '#D5EFEA',
    wetSand: '#C9BFA9',
    sandTint: '#E3DDD1',
    mossColor: '#5B8052',
    gardenStone: '#7B827C',
    solidMainA: '#F4F1EA',
    solidMainB: '#EFECE3',
    solidTrim: '#D8CFC2',
    stairA: '#C86D51',
    stairB: '#CE7458',
    litFloorFill: '#F6C667',
    litFloorOpacity: 0.78,
    litFloorBorder: '#B87A28',
    contactShadowColor: '#3E3830',
    contactShadowOpacity: 0.28,
    beamCore: '#FFF7DB',
    beamHalo: '#F6C667',
    beamCyanAccent: '#A6F5EE',
    beamHaloOpacity: 0.34,
    beamEndCore: '#FFF6D1',
    beamEndHalo: '#F6C667',
    beamEndHaloOpacity: 0.38,
    dustColor: '#FFE8A3',
    dustOpacity: 0.78,
    lightBridgeSlab: '#F6C667',
    lightBridgeEmissive: '#D99B29',
    lightBridgeEmissiveInt: 0.22,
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
    lanternEmissiveInt: 0.85,
    pineColors: ['#5B7A5E', '#4F6E53', '#68886A'],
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
    fogNear: 30,
    fogFar: 56,
    hemiSky: '#F7C9A9',
    hemiGround: '#6B526E',
    hemiIntensity: 1.15,
    keyPos: [14, 11, 10],
    keyIntensity: 0.92,
    keyColor: '#FFBA7A',
    fillPos: [-9, 8, -8],
    fillIntensity: 0.34,
    fillColor: '#B599C4',
    basaltUpper: '#30262E',
    basaltLower: '#221B22',
    woodFrame: '#2C1E23',
    pondColor: '#6D7A8A',
    pondBed: '#2B3548',
    pondEmissive: '#4A435C',
    pondEmissiveBase: 0.14,
    pondRipple: '#F5CBA7',
    wetSand: '#AE8D7A',
    sandTint: '#D8B7A2',
    mossColor: '#4B6B4D',
    gardenStone: '#65606A',
    solidMainA: '#E8CFC0',
    solidMainB: '#DEC3B3',
    solidTrim: '#B99888',
    stairA: '#C75E42',
    stairB: '#D26A4E',
    litFloorFill: '#FFD16B',
    litFloorOpacity: 0.84,
    litFloorBorder: '#C46F1E',
    contactShadowColor: '#1E141F',
    contactShadowOpacity: 0.32,
    beamCore: '#FFF8DF',
    beamHalo: '#FFBF52',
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
    lanternEmissiveInt: 1.55,
    pineColors: ['#4E6B57', '#425E4B', '#5D7B64'],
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
    fogNear: 30,
    fogFar: 56,
    hemiSky: '#C7DCF5',
    hemiGround: '#2C4A5E',
    hemiIntensity: 1.12,
    keyPos: [10, 16, 10],
    keyIntensity: 0.78,
    keyColor: '#DCEAFF',
    fillPos: [-8, 10, -7],
    fillIntensity: 0.36,
    fillColor: '#6EB6C7',
    basaltUpper: '#1C2230',
    basaltLower: '#131823',
    woodFrame: '#1D2230',
    pondColor: '#3B6678',
    pondBed: '#162F3F',
    pondEmissive: '#244A5C',
    pondEmissiveBase: 0.22,
    pondRipple: '#9FE3EB',
    wetSand: '#748596',
    sandTint: '#9AA8B8',
    mossColor: '#3B645A',
    gardenStone: '#546474',
    solidMainA: '#CDD6E3',
    solidMainB: '#C1CCD9',
    solidTrim: '#8E9CB0',
    stairA: '#B86454',
    stairB: '#C46F5E',
    litFloorFill: '#FFE084',
    litFloorOpacity: 0.88,
    litFloorBorder: '#E59F32',
    contactShadowColor: '#0A1022',
    contactShadowOpacity: 0.36,
    beamCore: '#FFFDF0',
    beamHalo: '#FFD76E',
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
    lanternEmissiveInt: 1.8,
    pineColors: ['#3F605C', '#34524F', '#4E726D'],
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
