// The raven and our own capital letters, as SVG paths. The search page script carries a copy (a test compares them).
const paths = {
  head: 'M5 44L12 23L22 9L31 7L37 12L34 19L30 23L33 33L25 44L24 31L15 44ZM29 11L32 14L29 17L26 14Z',
  beak: 'M37 12L47 21L33 19.5Z',
  lens: 'M42 24A18 18 0 1 1 24 6A18 18 0 0 1 42 24ZM37 37L45 45',
  glyphs: {
    A: 'M1 14L5 1L9 14M2.5 9.5H7.5',
    C: 'M9 2.5L7.5 1H3.5L1 3.5V10.5L3.5 13H7.5L9 11.5',
    E: 'M9 1H1V13H9M1 7H7',
    G: 'M9 2.5L7.5 1H3.5L1 3.5V10.5L3.5 13H6.5L9 10.5V7.5H5',
    H: 'M1 0V14M9 0V14M1 7H9',
    K: 'M1 0V14M9 0.5L2 7L9 13.5',
    M: 'M1 14V1.5L5 8L9 1.5V14',
    N: 'M1 14V1.5L9 12.5V0',
    R: 'M1 14V1H6.5L9 3.5V5.5L6.5 8H1M5 8L9 14',
    S: 'M9 2.5L7.5 1H3L1 3V5L3 7H7L9 9V11L7 13H2.5L1 11.5',
    U: 'M1 0V10L4 13H6L9 10V0',
    Z: 'M0.5 1H9L1 13H9.5'
  }
};

export default paths;
