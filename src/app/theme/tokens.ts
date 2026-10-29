/**
 * VocaNote design tokens — "highlighter on notebook paper".
 * Mirrors the variables defined in design/voca-note.design.pen.
 */
export const colors = {
  paper: '#FBF7F0',
  surface: '#FFFFFF',
  ink: '#1C1B33',
  inkMuted: '#5E5C78',
  inkFaint: '#6B6984',
  line: '#E9E3D7',
  brand: '#1E2A78',
  brandPressed: '#151E5C',
  brandSoft: '#E8EAFB',
  highlight: '#FFE066',
  stage: '#151A3F',
  stageRaised: '#222A5C',
  stageText: '#F4F3FF',
  stageMuted: '#A9ACD6',
  success: '#0A7A4F',
  successSoft: '#DDF5EA',
  danger: '#C0303A',
  dangerSoft: '#FDE6E6',
  warning: '#8A5A00',
  warningSoft: '#FFF3CC',
  white: '#FFFFFF',
  scrim: 'rgba(12, 14, 36, 0.97)',
} as const;

/** Answer tile colours. White text on each meets WCAG AA (4.5:1). */
export const answerColors = ['#D93B42', '#2F6FEB', '#7C4DFF', '#0A8455'] as const;
export const answerLetters = ['A', 'B', 'C', 'D'] as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radii = {
  sm: 10,
  md: 14,
  lg: 20,
  pill: 999,
} as const;

export const fonts = {
  regular: 'BeVietnamPro-Regular',
  medium: 'BeVietnamPro-Medium',
  semibold: 'BeVietnamPro-SemiBold',
  bold: 'BeVietnamPro-Bold',
  extrabold: 'BeVietnamPro-ExtraBold',
} as const;

export const typography = {
  display: { fontFamily: fonts.extrabold, fontSize: 34, lineHeight: 42 },
  title: { fontFamily: fonts.extrabold, fontSize: 26, lineHeight: 34 },
  heading: { fontFamily: fonts.bold, fontSize: 19, lineHeight: 26 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 23 },
  bodyStrong: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 23 },
  label: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  button: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 22 },
} as const;

export type TypographyVariant = keyof typeof typography;

/** Minimum comfortable touch target. */
export const touchTarget = 48;
