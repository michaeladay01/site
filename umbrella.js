/* umbrella.js
 *
 * The construction sheet that shares the reel frame with the other pieces.
 * A monochrome drawing of an umbrella over a Fibonacci block, split into four
 * layers that loop open into a stack of offset planes and close again.
 *
 * Almost none of the drawing is stored. Everything is a function of three
 * numbers - centre (1400, 700), unit U = 9.6 and radius R = 55U = 528 - because
 * every length on the sheet is 9.6 x a Fibonacci number:
 *
 *   9.6  19.2  28.8  48  76.8  124.8  201.6  326.4  528
 *
 * The tiling walks inward from the 528 square, shaving the remaining rectangle
 * on a side that rotates right, bottom, left, top. Each square carries a
 * quarter arc centred on the corner that rotates with it. The block is then
 * mirrored into all four quadrants. Checked against the original file: the
 * generated coordinates match it exactly.
 *
 * What is stored is what is drawn rather than derived - the six umbrella
 * panels, the annotation callouts and their letterforms, and the sheet
 * furniture. Those sit in PARTS below.
 *
 * Colour comes from tokens, never from the path data: everything black in the
 * original was rewritten to currentColor, everything white to .paper, so the
 * sheet follows the page into dark mode without a filter over it.
 *
 * No dependencies, no canvas. Four absolutely positioned SVGs and one rAF
 * loop, same lifecycle as the other pieces.
 */
(function () {
  'use strict';

  var CX = 1400, CY = 700, U = 9.6;
  var FIB = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55].map(function (n) { return n * U; });

  var SPREAD = 0.13;    /* step between planes, as a fraction of deck height */
  var SKEW   = 0.62;    /* horizontal step, as a fraction of the vertical one */
  var TRAVEL = 1500;    /* ms to open, and to close */
  var HOLD   = 1000;    /* ms held at each end */

  var DASH = ' stroke="currentColor" stroke-width="1.2" stroke-dasharray="2.4 2.4"';

  /* --- the Fibonacci tiling ---------------------------------------------- */

  var SIDES = ['right', 'bottom', 'left', 'top'];
  var PIVOT = { right: 'br', bottom: 'bl', left: 'tl', top: 'tr' };
  var CORNER = {
    br: function (c) { return [c.x1, c.y1]; },
    bl: function (c) { return [c.x0, c.y1]; },
    tl: function (c) { return [c.x0, c.y0]; },
    tr: function (c) { return [c.x1, c.y0]; }
  };
  var OPPOSITE = { br: ['tr', 'bl'], bl: ['br', 'tl'], tl: ['bl', 'tr'], tr: ['tl', 'br'] };

  function cells() {
    var out = [];
    var box = { x0: CX - FIB[8], y0: CY, x1: CX + FIB[9], y1: CY + FIB[9] };

    for (var i = FIB.length - 1; i >= 0; i--) {
      var s = FIB[i];
      var side = SIDES[(FIB.length - 1 - i) % 4];
      var sq;

      if (side === 'right') {
        sq = { x0: box.x1 - s, y0: box.y0, x1: box.x1, y1: box.y0 + s };
        box.x1 -= s;
      } else if (side === 'bottom') {
        sq = { x0: box.x0, y0: box.y1 - s, x1: box.x0 + s, y1: box.y1 };
        box.y1 -= s;
      } else if (side === 'left') {
        sq = { x0: box.x0, y0: box.y0, x1: box.x0 + s, y1: box.y0 + s };
        box.x0 += s;
      } else {
        sq = { x0: box.x1 - s, y0: box.y0, x1: box.x1, y1: box.y0 + s };
        box.y0 += s;
      }

      sq.size = s;
      sq.pivot = PIVOT[side];
      out.push(sq);
    }
    return out;
  }

  var CELLS = cells();

  /* The quarter circle inscribed in a cell, centred on its pivot corner. */
  function arc(c) {
    var p = CORNER[c.pivot](c);
    var ends = OPPOSITE[c.pivot];
    var a = CORNER[ends[0]](c), b = CORNER[ends[1]](c);
    var cross = (a[0] - p[0]) * (b[1] - p[1]) - (a[1] - p[1]) * (b[0] - p[0]);
    return 'M' + a[0] + ' ' + a[1] +
           'A' + c.size + ' ' + c.size + ' 0 0 ' + (cross > 0 ? 1 : 0) +
           ' ' + b[0] + ' ' + b[1];
  }

  function squares() {
    return CELLS.map(function (c) {
      return '<rect x="' + c.x0 + '" y="' + c.y0 + '" width="' + c.size +
             '" height="' + c.size + '" stroke="currentColor" stroke-width="1.2"/>';
    }).join('');
  }

  function spiral() {
    return CELLS.map(function (c) {
      return '<path d="' + arc(c) + '"' + DASH + '/>';
    }).join('');
  }

  /* The three mirrored copies. The fourth is the block above, drawn solid. */
  var MIRRORS = [
    'translate(0 ' + CY * 2 + ') scale(1 -1)',
    'translate(' + CX * 2 + ' 0) scale(-1 1)',
    'translate(' + CX * 2 + ' ' + CY * 2 + ') scale(-1 -1)'
  ];

  /* --- circles ------------------------------------------------------------ */

  /* Six ellipses on a ring of R - 100.8, each turned tangential. */
  function circles() {
    var out = '';
    for (var i = 0; i < 6; i++) {
      var a = i * 60 * Math.PI / 180;
      var cx = CX + (FIB[9] - 100.8) * Math.cos(a);
      var cy = CY + (FIB[9] - 100.8) * Math.sin(a);
      var rot = ((i * 60 + 90 + 89) % 180) - 89;
      out += '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + FIB[8] +
             '" ry="100.8" transform="rotate(' + rot + ' ' + cx + ' ' + cy + ')"' +
             DASH + '/>';
    }
    return out;
  }

  /* --- axes and ribs ------------------------------------------------------ */

  var AXES = [90, 30, -30];
  var LEN = 1992;

  function axis(deg, offset) {
    var a = deg * Math.PI / 180;
    var hx = LEN / 2 * Math.cos(a), hy = LEN / 2 * Math.sin(a);
    var ox = offset * Math.sin(a), oy = -offset * Math.cos(a);
    return 'M' + (CX - hx + ox) + ' ' + (CY - hy + oy) +
           'L' + (CX + hx + ox) + ' ' + (CY + hy + oy);
  }

  function guides() {
    return AXES.map(function (d) {
      return '<path d="' + axis(d, 0) + '" stroke="currentColor" stroke-opacity="0.2"' +
             ' stroke-width="1.2" stroke-dasharray="2.4 2.4"/>';
    }).join('');
  }

  /* Each rib is a pair of dotted lines straddling its axis by 2U. In the
     original these were 235kB of outlined dots; they are two strokes. */
  function ribs() {
    var out = '';
    AXES.forEach(function (d) {
      [2 * U, -2 * U].forEach(function (o) {
        out += '<path d="' + axis(d, o) + '" stroke="currentColor"' +
               ' stroke-width="1.2" stroke-dasharray="1.2 2.4"/>';
      });
    });
    return out;
  }

  /* --- the drawn parts ---------------------------------------------------- */

  var PARTS = {
    umbrella: '<path d="M1695.53 892.784C1706.24 898.968 1704.74 915.047 1693.22 919.548C1652.26 935.552 1608.02 956.8 1563.2 982.676C1518.39 1008.55 1477.87 1036.24 1443.53 1063.71C1433.87 1071.43 1419.2 1064.69 1419.2 1052.32L1419.2 749.875C1419.2 742.485 1427.2 737.866 1433.6 741.561L1695.53 892.784Z" class="paper" fill="currentColor"/>' +
    '<path d="M1380.8 1052.32C1380.8 1064.68 1366.13 1071.43 1356.47 1063.7C1322.13 1036.23 1281.61 1008.54 1236.8 982.669C1191.98 956.796 1147.75 935.55 1106.79 919.547C1095.27 915.046 1093.77 898.967 1104.48 892.784L1366.4 741.568C1372.8 737.873 1380.8 742.492 1380.8 749.882V1052.32Z" class="paper" fill="currentColor"/>' +
    '<path d="M1347.2 691.68C1353.6 695.375 1353.6 704.613 1347.2 708.308L1085.28 859.528C1074.57 865.712 1061.4 856.377 1063.26 844.15C1069.88 800.678 1073.6 751.745 1073.6 699.999C1073.6 648.249 1069.88 599.312 1063.26 555.838C1061.39 543.611 1074.57 534.276 1085.28 540.46L1347.2 691.68Z" class="paper" fill="currentColor"/>' +
    '<path d="M1714.71 540.469C1725.42 534.285 1738.6 543.62 1736.74 555.847C1730.12 599.319 1726.4 648.253 1726.4 699.999C1726.4 751.741 1730.12 800.672 1736.73 844.142C1738.6 856.368 1725.42 865.703 1714.71 859.519L1452.8 708.308C1446.4 704.613 1446.4 695.375 1452.8 691.68L1714.71 540.469Z" class="paper" fill="currentColor"/>' +
    '<path d="M1419.2 347.685C1419.2 335.318 1433.87 328.574 1443.53 336.299C1477.87 363.768 1518.38 391.456 1563.2 417.328C1608.01 443.202 1652.25 464.447 1693.21 480.45C1704.73 484.951 1706.22 501.03 1695.51 507.214L1433.6 658.429C1427.2 662.124 1419.2 657.506 1419.2 650.115V347.685Z" class="paper" fill="currentColor"/>' +
    '<path d="M1380.8 650.108C1380.8 657.499 1372.8 662.117 1366.4 658.422L1104.49 507.211C1093.78 501.027 1095.28 484.949 1106.8 480.447C1147.75 464.444 1191.98 443.2 1236.79 417.329C1281.61 391.455 1322.13 363.766 1356.47 336.295C1366.13 328.569 1380.8 335.313 1380.8 347.681V650.108Z" class="paper" fill="currentColor"/>',
    annotations: '<path d="M1070.14 901.591L1073.6 905.055L1077.07 901.591L1073.6 898.127L1070.14 901.591ZM1278.66 901.591L1275.2 898.127L1271.74 901.591L1275.2 905.055L1278.66 901.591ZM1073.6 901.591V902.191H1275.2V901.591V900.991H1073.6V901.591Z" fill="currentColor"/>' +
    '<path d="M1300.54 824.796L1304 828.26L1307.46 824.796L1304 821.332L1300.54 824.796ZM1326.66 824.796L1323.2 821.332L1319.74 824.796L1323.2 828.26L1326.66 824.796ZM1304 824.796V825.396H1323.2V824.796V824.196H1304V824.796Z" fill="currentColor"/>' +
    '<path d="M1275.2 821.335L1271.74 824.799L1275.2 828.263L1278.67 824.799L1275.2 821.335ZM1275.2 857.063L1278.67 853.599L1275.2 850.135L1271.74 853.599L1275.2 857.063ZM1275.2 824.799H1274.6V853.599H1275.2H1275.8V824.799H1275.2Z" fill="currentColor"/>' +
    '<path d="M1313.6 815.199L1313 815.199L1313 816.399L1313.6 816.399L1314.2 816.399L1314.2 815.199L1313.6 815.199ZM1313.6 818.799L1313 818.799L1313 821.199L1313.6 821.199L1314.2 821.199L1314.2 818.799L1313.6 818.799ZM1313.6 823.599L1313 823.599L1313 824.799L1313.6 824.799L1314.2 824.799L1314.2 823.599L1313.6 823.599Z" fill="currentColor"/>' +
    '<path d="M1265.6 839.199V839.799H1266.8V839.199V838.599H1265.6V839.199ZM1269.2 839.199V839.799H1271.6V839.199V838.599H1269.2V839.199ZM1274 839.199V839.799H1275.2V839.199V838.599H1274V839.199Z" fill="currentColor"/>' +
    '<path d="M1931.46 699.999L1928 696.535L1924.54 699.999L1928 703.463L1931.46 699.999ZM1396.54 699.999L1400 703.463L1403.46 699.999L1400 696.535L1396.54 699.999ZM1928 699.999L1928 699.399L1400 699.399L1400 699.999L1400 700.599L1928 700.599L1928 699.999Z" fill="currentColor"/>' +
    '<path d="M1070.14 700L1073.6 703.464L1077.07 700L1073.6 696.536L1070.14 700ZM1403.47 700L1400 696.536L1396.54 700L1400 703.464L1403.47 700ZM1073.6 700V700.6L1400 700.6V700V699.4L1073.6 699.4V700Z" fill="currentColor"/>' +
    '<rect width="25.2" height="27.6" transform="translate(1161.8 887.791)" fill="currentColor"/>' +
    '<path d="M1174.43 909.231C1169.9 909.231 1168.6 907.335 1168.6 900.855C1168.6 894.351 1169.9 892.431 1174.41 892.431C1177.6 892.431 1178.97 893.391 1179.26 896.631H1177.22C1176.86 894.543 1176.14 894.183 1174.53 894.183C1171.51 894.183 1170.67 895.623 1170.67 900.807C1170.67 906.015 1171.51 907.479 1174.46 907.479C1176.33 907.479 1177.05 906.903 1177.36 905.151H1179.4C1179.11 908.295 1177.65 909.231 1174.43 909.231Z" class="paper" fill="currentColor"/>' +
    '<rect width="25.2" height="27.6" transform="translate(1301 787.6)" fill="currentColor"/>' +
    '<path d="M1307.68 808.8V792.48H1309.74V799.344H1316.27V792.48H1318.33V808.8H1316.27V801.24H1309.74V808.8H1307.68Z" class="paper" fill="currentColor"/>' +
    '<rect width="25.2" height="27.6" transform="translate(1240.4 824.799)" fill="currentColor"/>' +
    '<path d="M1248.3 845.999V844.103H1251.37V831.575H1248.47V829.679H1256.34V831.575H1253.44V844.103H1256.48V845.999H1248.3Z" class="paper" fill="currentColor"/>' +
    '<rect width="25.2" height="27.6" transform="translate(1651.4 686.2)" fill="currentColor"/>' +
    '<path d="M1657.19 707.4L1661.87 691.08H1664.99L1669.67 707.4H1667.63L1666.43 703.272H1660.4L1659.23 707.4H1657.19ZM1660.88 701.472H1665.97L1663.52 692.832H1663.33L1660.88 701.472Z" class="paper" fill="currentColor"/>' +
    '<rect width="25.2" height="27.6" transform="translate(1224.2 686.199)" fill="currentColor"/>' +
    '<path d="M1235.25 707.591C1233.69 707.591 1232.75 707.543 1231.17 707.399L1231.17 691.079C1233.04 690.983 1233.78 690.959 1234.43 690.959C1239.5 690.959 1241.01 691.943 1241.01 695.279C1241.01 697.559 1240.48 698.351 1238.73 698.759V698.903C1241.01 699.551 1241.68 700.511 1241.68 703.079C1241.68 706.559 1240.22 707.591 1235.25 707.591ZM1233.18 705.647C1234.14 705.767 1234.77 705.791 1235.87 705.767C1238.75 705.695 1239.62 705.023 1239.62 702.839C1239.62 700.535 1238.85 699.863 1236.28 699.863H1233.18L1233.18 705.647ZM1233.18 698.087H1236.86C1238.51 698.015 1238.99 697.439 1238.99 695.519C1238.99 693.599 1238.39 692.975 1236.33 692.831C1235.25 692.735 1234.53 692.735 1233.18 692.783L1233.18 698.087Z" class="paper" fill="currentColor"/>' +
    '<path d="M868.536 699.957L872 703.421L875.464 699.957L872 696.493L868.536 699.957ZM1077.06 699.957L1073.6 696.493L1070.13 699.957L1073.6 703.421L1077.06 699.957ZM872 699.957V700.557L1073.6 700.557V699.957V699.357L872 699.357V699.957Z" fill="currentColor"/>' +
    '<path d="M972.195 696.494L968.731 699.958L972.195 703.422L975.659 699.958L972.195 696.494ZM972.195 1029.82L975.659 1026.36L972.195 1022.89L968.731 1026.36L972.195 1029.82ZM972.195 699.958L971.595 699.958L971.595 1026.36L972.195 1026.36L972.795 1026.36L972.795 699.958L972.195 699.958Z" fill="currentColor"/>' +
    '<path d="M972.195 370.159L968.731 373.623L972.195 377.087L975.659 373.623L972.195 370.159ZM972.195 703.488L975.659 700.024L972.195 696.56L968.731 700.024L972.195 703.488ZM972.195 373.623L971.595 373.623L971.595 700.024L972.195 700.024L972.795 700.024L972.795 373.623L972.195 373.623Z" fill="currentColor"/>' +
    '<rect width="25.2" height="27.6" transform="translate(959.594 849.356)" fill="currentColor"/>' +
    '<path d="M970.638 870.749C969.078 870.749 968.142 870.701 966.558 870.557L966.558 854.237C968.43 854.141 969.174 854.117 969.822 854.117C974.886 854.117 976.398 855.101 976.398 858.437C976.398 860.717 975.87 861.509 974.118 861.917V862.061C976.398 862.709 977.07 863.669 977.07 866.237C977.07 869.717 975.606 870.749 970.638 870.749ZM968.574 868.805C969.534 868.925 970.158 868.949 971.262 868.925C974.142 868.853 975.006 868.181 975.006 865.997C975.006 863.693 974.238 863.021 971.67 863.021H968.574L968.574 868.805ZM968.574 861.245H972.246C973.902 861.173 974.382 860.597 974.382 858.677C974.382 856.757 973.782 856.133 971.718 855.989C970.638 855.893 969.918 855.893 968.574 855.941L968.574 861.245Z" class="paper" fill="currentColor"/>' +
    '<rect width="25.2" height="27.6" transform="translate(959.594 522.954)" fill="currentColor"/>' +
    '<path d="M970.638 544.346C969.078 544.346 968.142 544.298 966.558 544.154L966.558 527.834C968.43 527.738 969.174 527.714 969.822 527.714C974.886 527.714 976.398 528.698 976.398 532.034C976.398 534.314 975.87 535.106 974.118 535.514V535.658C976.398 536.306 977.07 537.266 977.07 539.834C977.07 543.314 975.606 544.346 970.638 544.346ZM968.574 542.402C969.534 542.522 970.158 542.546 971.262 542.522C974.142 542.45 975.006 541.778 975.006 539.594C975.006 537.29 974.238 536.618 971.67 536.618H968.574L968.574 542.402ZM968.574 534.842H972.246C973.902 534.77 974.382 534.194 974.382 532.274C974.382 530.354 973.782 529.73 971.718 529.586C970.638 529.49 969.918 529.49 968.574 529.538L968.574 534.842Z" class="paper" fill="currentColor"/>' +
    '<rect width="25.2" height="27.6" transform="translate(960.195 686.156)" fill="currentColor"/>' +
    '<path d="M972.824 707.596C968.288 707.596 966.992 705.7 966.992 699.22C966.992 692.716 968.288 690.796 972.8 690.796C975.992 690.796 977.36 691.756 977.648 694.996H975.608C975.248 692.908 974.528 692.548 972.92 692.548C969.896 692.548 969.056 693.988 969.056 699.172C969.056 704.38 969.896 705.844 972.848 705.844C974.72 705.844 975.44 705.268 975.752 703.516H977.792C977.504 706.66 976.04 707.596 972.824 707.596Z" class="paper" fill="currentColor"/>' +
    '<circle cx="1390.4" cy="609.999" r="9.6" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2.4 2.4"/>' +
    '<circle cx="1371.2" cy="650.071" r="9.6" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2.4 2.4"/>' +
    '<circle cx="1111.53" cy="494.296" r="14.4" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2.4 2.4"/>' +
    '<circle cx="1409.6" cy="609.999" r="9.6" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2.4 2.4"/>' +
    '<path d="M1361.6 610L1361.6 610.6L1362.8 610.6L1362.8 610L1362.8 609.4L1361.6 609.4L1361.6 610ZM1365.2 610L1365.2 610.6L1367.6 610.6L1367.6 610L1367.6 609.4L1365.2 609.4L1365.2 610ZM1370 610L1370 610.6L1372.4 610.6L1372.4 610L1372.4 609.4L1370 609.4L1370 610ZM1374.8 610L1374.8 610.6L1377.2 610.6L1377.2 610L1377.2 609.4L1374.8 609.4L1374.8 610ZM1379.6 610L1379.6 610.6L1380.8 610.6L1380.8 610L1380.8 609.4L1379.6 609.4L1379.6 610Z" fill="currentColor"/>' +
    '<path d="M1125.93 494.298L1125.93 494.898L1127.13 494.898L1127.13 494.298L1127.13 493.698L1125.93 493.698L1125.93 494.298ZM1129.53 494.298L1129.53 494.898L1131.93 494.898L1131.93 494.298L1131.93 493.698L1129.53 493.698L1129.53 494.298ZM1134.33 494.298L1134.33 494.898L1136.73 494.898L1136.73 494.298L1136.73 493.698L1134.33 493.698L1134.33 494.298ZM1139.13 494.298L1139.13 494.898L1141.53 494.898L1141.53 494.298L1141.53 493.698L1139.13 493.698L1139.13 494.298ZM1143.93 494.298L1143.93 494.898L1145.13 494.898L1145.13 494.298L1145.13 493.698L1143.93 493.698L1143.93 494.298Z" fill="currentColor"/>' +
    '<path d="M1355.85 623.8L1355.33 624.1L1355.97 625.212L1356.49 624.912L1357.01 624.612L1356.37 623.5L1355.85 623.8ZM1357.78 627.137L1357.26 627.437L1358.54 629.661L1359.06 629.361L1359.58 629.061L1358.3 626.837L1357.78 627.137ZM1360.35 631.586L1359.83 631.886L1361.11 634.11L1361.63 633.81L1362.15 633.51L1360.87 631.286L1360.35 631.586ZM1362.92 636.035L1362.4 636.335L1363.68 638.559L1364.2 638.259L1364.72 637.959L1363.43 635.735L1362.92 636.035ZM1365.48 640.484L1364.96 640.784L1365.61 641.896L1366.13 641.596L1366.65 641.296L1366 640.184L1365.48 640.484Z" fill="currentColor"/>' +
    '<rect width="25.2" height="27.6" transform="translate(1336.4 596.199)" fill="currentColor"/>' +
    '<path d="M1343.08 617.399V601.079H1345.14V607.943H1351.67V601.079H1353.73V617.399H1351.67V609.839H1345.14V617.399H1343.08Z" class="paper" fill="currentColor"/>' +
    '<rect width="25.2" height="27.6" transform="translate(1145.13 480.496)" fill="currentColor"/>' +
    '<path d="M1153.03 501.696V499.8H1156.11V487.272H1153.2V485.376H1161.07V487.272H1158.17V499.8H1161.22V501.696H1153.03Z" class="paper" fill="currentColor"/>',
    frame: '<rect x="2636.6" y="1236.6" width="142.8" height="142.8" stroke="currentColor" stroke-width="1.2"/>' +
    '<path d="M2750.1 1335.47C2751.63 1336.35 2751.42 1338.64 2749.78 1339.28C2743.94 1341.56 2737.64 1344.59 2731.25 1348.27C2724.87 1351.96 2719.09 1355.9 2714.2 1359.82C2712.83 1360.92 2710.74 1359.96 2710.74 1358.19L2710.74 1315.11C2710.74 1314.05 2711.88 1313.4 2712.79 1313.92L2750.1 1335.47Z" fill="currentColor"/>' +
    '<path d="M2705.26 1358.19C2705.26 1359.96 2703.17 1360.92 2701.8 1359.82C2696.91 1355.9 2691.13 1351.96 2684.75 1348.27C2678.36 1344.59 2672.06 1341.56 2666.23 1339.28C2664.59 1338.64 2664.37 1336.35 2665.9 1335.47L2703.21 1313.92C2704.13 1313.4 2705.26 1314.05 2705.26 1315.11V1358.19Z" fill="currentColor"/>' +
    '<path d="M2700.48 1306.82C2701.39 1307.34 2701.39 1308.66 2700.48 1309.18L2663.16 1330.73C2661.64 1331.61 2659.76 1330.28 2660.03 1328.54C2660.97 1322.34 2661.5 1315.37 2661.5 1308C2661.5 1300.63 2660.97 1293.66 2660.03 1287.46C2659.76 1285.72 2661.64 1284.39 2663.16 1285.27L2700.48 1306.82Z" fill="currentColor"/>' +
    '<path d="M2752.84 1285.27C2754.36 1284.39 2756.24 1285.72 2755.97 1287.46C2755.03 1293.66 2754.5 1300.63 2754.5 1308C2754.5 1315.37 2755.03 1322.34 2755.97 1328.54C2756.24 1330.28 2754.36 1331.61 2752.84 1330.73L2715.52 1309.18C2714.61 1308.66 2714.61 1307.34 2715.52 1306.82L2752.84 1285.27Z" fill="currentColor"/>' +
    '<path d="M2710.74 1257.81C2710.74 1256.04 2712.83 1255.08 2714.2 1256.18C2719.09 1260.1 2724.87 1264.04 2731.25 1267.73C2737.64 1271.41 2743.94 1274.44 2749.77 1276.72C2751.41 1277.36 2751.63 1279.65 2750.1 1280.53L2712.79 1302.08C2711.88 1302.6 2710.74 1301.95 2710.74 1300.89V1257.81Z" fill="currentColor"/>' +
    '<path d="M2705.26 1300.89C2705.26 1301.95 2704.13 1302.6 2703.21 1302.08L2665.9 1280.53C2664.37 1279.65 2664.59 1277.36 2666.23 1276.72C2672.06 1274.44 2678.36 1271.41 2684.75 1267.73C2691.13 1264.04 2696.91 1260.1 2701.8 1256.18C2703.17 1255.08 2705.26 1256.04 2705.26 1257.81V1300.89Z" fill="currentColor"/>' +
    '<g clip-path="url(#clip1_550_11605)"><rect x="872" y="1294.16" width="1.2" height="27.6" fill="currentColor"/><rect x="873.203" y="1307.36" width="1053.6" height="1.2" fill="currentColor"/><rect x="1926.8" y="1294.16" width="1.2" height="27.6" fill="currentColor"/></g>' +
    '<rect width="81.8" height="26.8" transform="translate(1359.1 1294.24)" fill="currentColor"/>' +
    '<path d="M1371.56 1315.28C1367.12 1315.28 1366.21 1314.49 1366.21 1310.7C1366.21 1308.44 1366.73 1307.7 1369.25 1306.31V1306.16C1367.07 1304.99 1366.61 1304.34 1366.61 1302.39C1366.61 1299.15 1367.45 1298.48 1371.56 1298.48C1375.69 1298.48 1376.53 1299.15 1376.53 1302.39C1376.53 1304.34 1376.07 1304.99 1373.89 1306.16V1306.31C1376.43 1307.72 1376.96 1308.47 1376.96 1310.7C1376.96 1314.49 1376.02 1315.28 1371.56 1315.28ZM1368.2 1310.79C1368.2 1313.05 1368.77 1313.51 1371.56 1313.51C1374.39 1313.51 1374.97 1313.05 1374.97 1310.84C1374.97 1308.71 1374.39 1308.06 1371.56 1307.03C1368.77 1308.03 1368.2 1308.68 1368.2 1310.79ZM1368.61 1302.39C1368.61 1304.19 1369.11 1304.72 1371.56 1305.42C1374.03 1304.7 1374.53 1304.19 1374.53 1302.42C1374.53 1300.62 1374.03 1300.23 1371.56 1300.23C1369.11 1300.23 1368.61 1300.59 1368.61 1302.39ZM1385.47 1315.28C1381.03 1315.28 1380.12 1314.49 1380.12 1310.7C1380.12 1308.44 1380.64 1307.7 1383.16 1306.31V1306.16C1380.98 1304.99 1380.52 1304.34 1380.52 1302.39C1380.52 1299.15 1381.36 1298.48 1385.47 1298.48C1389.6 1298.48 1390.44 1299.15 1390.44 1302.39C1390.44 1304.34 1389.98 1304.99 1387.8 1306.16V1306.31C1390.34 1307.72 1390.87 1308.47 1390.87 1310.7C1390.87 1314.49 1389.93 1315.28 1385.47 1315.28ZM1382.11 1310.79C1382.11 1313.05 1382.68 1313.51 1385.47 1313.51C1388.3 1313.51 1388.88 1313.05 1388.88 1310.84C1388.88 1308.71 1388.3 1308.06 1385.47 1307.03C1382.68 1308.03 1382.11 1308.68 1382.11 1310.79ZM1382.52 1302.39C1382.52 1304.19 1383.02 1304.72 1385.47 1305.42C1387.94 1304.7 1388.44 1304.19 1388.44 1302.42C1388.44 1300.62 1387.94 1300.23 1385.47 1300.23C1383.02 1300.23 1382.52 1300.59 1382.52 1302.39ZM1399.36 1308.78C1398.52 1308.78 1398.37 1308.68 1398.28 1308.2C1398.18 1307.79 1398.16 1307.53 1398.16 1306.98C1398.16 1306.19 1398.2 1306.11 1398.28 1305.78C1398.4 1305.25 1398.49 1305.18 1399.36 1305.18C1400.2 1305.18 1400.34 1305.27 1400.44 1305.75C1400.53 1306.16 1400.56 1306.43 1400.56 1306.98C1400.56 1307.77 1400.51 1307.84 1400.44 1308.18C1400.32 1308.71 1400.22 1308.78 1399.36 1308.78ZM1393.91 1306.98C1393.91 1304.46 1394.15 1303.19 1394.39 1302.18C1395.13 1299.03 1395.95 1298.58 1399.4 1298.58C1402.86 1298.58 1403.68 1299.03 1404.42 1302.18C1404.66 1303.19 1404.9 1304.46 1404.9 1306.98C1404.9 1309.5 1404.68 1310.77 1404.44 1311.78C1403.7 1314.92 1402.86 1315.38 1399.4 1315.38C1395.95 1315.38 1395.11 1314.92 1394.36 1311.78C1394.12 1310.77 1393.91 1309.5 1393.91 1306.98ZM1395.95 1306.98C1395.95 1309.35 1396.19 1310.46 1396.31 1311.15C1396.62 1312.91 1397.08 1313.6 1399.4 1313.6C1401.73 1313.6 1402.19 1312.91 1402.5 1311.15C1402.62 1310.46 1402.86 1309.35 1402.86 1306.98C1402.86 1304.6 1402.62 1303.5 1402.5 1302.8C1402.19 1301.05 1401.73 1300.35 1399.4 1300.35C1397.08 1300.35 1396.62 1301.05 1396.31 1302.8C1396.19 1303.5 1395.95 1304.6 1395.95 1306.98ZM1408.3 1320.2V1302.51H1410.29V1303.81H1410.46C1411.39 1302.56 1412.14 1302.2 1413.82 1302.2C1417.68 1302.2 1418.83 1303.69 1418.83 1308.75C1418.83 1313.79 1417.71 1315.28 1413.87 1315.28C1411.99 1315.28 1411.25 1314.92 1410.48 1313.67H1410.29V1320.2H1408.3ZM1410.24 1308.75C1410.24 1312.4 1410.96 1313.48 1413.39 1313.48C1416 1313.48 1416.79 1312.4 1416.79 1308.75C1416.79 1305.08 1416 1304 1413.39 1304C1410.96 1304 1410.24 1305.08 1410.24 1308.75ZM1421.66 1315.04L1425.93 1308.71L1421.87 1302.51H1424.2L1427.2 1307.41H1427.25L1430.25 1302.51H1432.58L1428.5 1308.71L1432.79 1315.04H1430.42L1427.22 1310.1H1427.2L1424.03 1315.04H1421.66Z" class="paper" fill="currentColor"/>'
  };

  /* --- the four layers, in paint order ------------------------------------ */

  function layers() {
    return [
      PARTS.umbrella,
      circles(),
      MIRRORS.map(function (m) {
        return '<g opacity="0.15" transform="' + m + '">' + spiral() + '</g>';
      }).join('') + squares() + spiral(),
      ribs() + guides() + PARTS.annotations + PARTS.frame
    ];
  }

  function svg(inner) {
    return '<svg viewBox="0 0 2800 1400" fill="none" aria-hidden="true">' + inner + '</svg>';
  }

  /* --- the piece ---------------------------------------------------------- */

  function mount(root) {
    var sheet = root.querySelector('.umbrella-sheet');
    var deck = root.querySelector('.umbrella-deck');
    if (!sheet || !deck) return function () {};

    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    var planes = layers().map(function (markup) {
      var el = document.createElement('div');
      el.className = 'umbrella-plane';
      el.innerHTML = '<i class="umbrella-edge"></i>' + svg(markup);
      deck.appendChild(el);
      return el;
    });

    var mid = (planes.length - 1) / 2;
    var open = false;

    /* How far the stack has to be apart before the plane edges are drawn.
       It was 0.002, which is the instant motion begins - so the edges came up
       while the planes were still on top of each other, and on the way back
       they were still fading as the planes converged, stacking into nested
       rectangles. At a third of the spread they arrive once the planes are
       clearly apart and are gone well before they rejoin. */
    var EDGE_AT = 0.33;

    function layout(t) {
      if ((t > EDGE_AT) !== open) {
        open = t > EDGE_AT;
        deck.classList.toggle('is-open', open);
      }

      var step = deck.clientHeight * SPREAD;
      planes.forEach(function (el, i) {
        var rank = i - mid;
        el.style.transform =
          'translate3d(' + (-rank * step * SKEW * t).toFixed(2) + 'px,' +
          (rank * step * t).toFixed(2) + 'px,0)';
      });

      /* Shrink just enough that the open stack still clears the frame. The
         deck is 2:1 inside a 16:9 frame, so measure against the frame - the
         slack above and below the sheet is part of the room it has. */
      var reach = (planes.length - 1) * t;
      var dw = deck.clientWidth, dh = deck.clientHeight;
      var fw = sheet.clientWidth, fh = sheet.clientHeight;
      if (!dw || !dh || !fw || !fh) return;
      var s = Math.min(
        1,
        fw / (dw + reach * step * SKEW),
        fh / (dh + reach * step)
      );
      deck.style.setProperty('--umbrella-scale', s.toFixed(4));
    }

    /* --- the loop --------------------------------------------------------- */

    var CYCLE = TRAVEL * 2 + HOLD * 2;
    var raf = 0, running = false, stopped = false;

    function ease(x) {
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    }

    function phase(ms) {
      var p = ms % CYCLE;
      if (p < TRAVEL) return ease(p / TRAVEL);
      if (p < TRAVEL + HOLD) return 1;
      if (p < TRAVEL * 2 + HOLD) return ease(1 - (p - TRAVEL - HOLD) / TRAVEL);
      return 0;
    }

    function frame(now) {
      layout(phase(now));
      raf = requestAnimationFrame(frame);
    }

    function start() {
      if (running || stopped || reduced.matches) return;
      running = true;
      raf = requestAnimationFrame(frame);
    }

    function stop() {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }

    layout(0);

    var io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) start();
        else stop();
      }, { threshold: 0 });
      io.observe(deck);
    } else {
      start();
    }

    function onVisibility() {
      if (document.hidden) stop();
      else start();
    }
    function onResize() {
      /* Unhidden, or the window changed: it has a size again, so re-measure
         and make sure the loop is going. */
      if (!deck.clientWidth || !deck.clientHeight) return;
      if (!running) start();
      if (!running) layout(0);
    }
    function onMotionChange() {
      if (reduced.matches) { stop(); layout(0); }
      else start();
    }

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', onResize);
    if (reduced.addEventListener) reduced.addEventListener('change', onMotionChange);

    return function teardown() {
      stopped = true;
      stop();
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
      if (reduced.removeEventListener) reduced.removeEventListener('change', onMotionChange);
      planes.forEach(function (el) { el.remove(); });
    };
  }

  window.Pieces = window.Pieces || {};
  window.Pieces.umbrella = { mount: mount };
})();
