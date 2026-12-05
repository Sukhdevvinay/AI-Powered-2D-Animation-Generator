// Registers reusable editable vector assemblies with searchable metadata,
// geometry, bounds, anchors, and component relationships.
import { searchAssetMetadata } from './assetSearch.js';

const templates = new Map();

function identityMatrix() {
  return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
}

function composeMatrix(parent, local) {
  return {
    a: parent.a * local.a + parent.c * local.b,
    b: parent.b * local.a + parent.d * local.b,
    c: parent.a * local.c + parent.c * local.d,
    d: parent.b * local.c + parent.d * local.d,
    e: parent.a * local.e + parent.c * local.f + parent.e,
    f: parent.b * local.e + parent.d * local.f + parent.f,
  };
}

function templateBounds(components) {
  const transforms = new Map();
  const points = [];
  function visit(item) {
    const radians = (item.rotation * Math.PI) / 180;
    const local = {
      a: Math.cos(radians),
      b: Math.sin(radians),
      c: -Math.sin(radians),
      d: Math.cos(radians),
      e: item.x,
      f: item.y,
    };
    const parent = item.parentId
      ? transforms.get(item.parentId)
      : identityMatrix();
    const transform = composeMatrix(parent, local);
    transforms.set(item.id, transform);
    const pathXs = item.type === 'path'
      ? item.points.filter((_, index) => index % 2 === 0)
      : [];
    const pathYs = item.type === 'path'
      ? item.points.filter((_, index) => index % 2 === 1)
      : [];
    const pathPadding = item.type === 'path' ? item.strokeWidth / 2 : 0;
    const left = item.type === 'path'
      ? Math.min(...pathXs) - pathPadding
      : item.type === 'circle'
        ? -item.radius
        : -item.width / 2;
    const right = item.type === 'path'
      ? Math.max(...pathXs) + pathPadding
      : item.type === 'circle'
        ? item.radius
        : item.width / 2;
    const top = item.type === 'path'
      ? Math.min(...pathYs) - pathPadding
      : item.type === 'circle'
        ? -item.radius
        : -item.height / 2;
    const bottom = item.type === 'path'
      ? Math.max(...pathYs) + pathPadding
      : item.type === 'circle'
        ? item.radius
        : item.height / 2;
    const corners = [
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
    ];
    for (const [x, y] of corners) {
      points.push({
        x: transform.a * x + transform.c * y + transform.e,
        y: transform.b * x + transform.d * y + transform.f,
      });
    }
    for (const child of components.filter((part) => part.parentId === item.id)) {
      visit(child);
    }
  }
  for (const root of components.filter((item) => item.parentId === null)) {
    visit(root);
  }
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  const right = Math.max(...points.map((point) => point.x));
  const bottom = Math.max(...points.map((point) => point.y));
  const width = right - left;
  const height = bottom - top;
  return {
    x: left,
    y: top,
    width,
    height,
    origin: {
      x: (0 - left) / width,
      y: (0 - top) / height,
    },
  };
}

function component(id, type, x, y, fill, dimensions, parentId = null, rotation = 0) {
  return {
    id,
    type,
    parentId,
    x,
    y,
    rotation,
    fill,
    ...dimensions,
  };
}

export function registerObjectTemplate(template) {
  if (
    !template ||
    typeof template.id !== 'string' ||
    !/^[a-z][a-z0-9_-]*$/.test(template.id) ||
    typeof template.label !== 'string' ||
    typeof template.createComponents !== 'function' ||
    (template.category !== undefined &&
      (typeof template.category !== 'string' ||
        !template.category.trim() ||
        template.category.length > 64)) ||
    (template.tags !== undefined &&
      (!Array.isArray(template.tags) ||
        template.tags.some(
          (tag) =>
            typeof tag !== 'string' ||
            !tag.trim() ||
            tag.length > 40,
        )))
  ) {
    throw new Error('Object templates require a valid id, label, and component factory.');
  }
  templates.set(template.id, {
    ...template,
    category: template.category ?? 'prop',
    tags: [...new Set((template.tags ?? []).map((tag) => tag.trim()))],
  });
}
// Tree
registerObjectTemplate({
  id: 'tree',
  label: 'Tree',
  category: 'environment',
  tags: ['tree', 'plant', 'park', 'nature'],
  createComponents: (id) => [
    component(`${id}_trunk`, 'rectangle', 0, 42, '#8a593d', {
      width: 28,
      height: 100,
    }),
    component(`${id}_branch_left`, 'path', 0, 9, '#74462f', {
      points: [0, 20, -13, -2, -39, -22, -61, -49],
      tension: 0.35,
      stroke: '#74462f',
      strokeWidth: 13,
      closed: false,
    }),
    component(`${id}_branch_right`, 'path', 0, 8, '#74462f', {
      points: [0, 18, 14, -5, 39, -24, 58, -51],
      tension: 0.35,
      stroke: '#74462f',
      strokeWidth: 12,
      closed: false,
    }),
    component(`${id}_canopy_silhouette`, 'path', 0, -73, '#2f854e', {
      points: [
        -3, -96, 27, -86, 45, -102, 69, -81, 87, -57, 78, -31, 94, -10,
        72, 10, 48, 21, 19, 9, -5, 19, -31, 7, -56, 20, -79, 3,
        -95, -20, -82, -45, -92, -70, -66, -86, -38, -75,
      ],
      tension: 0.55,
      stroke: '#286f45',
      strokeWidth: 3,
      closed: true,
    }),
    component(`${id}_canopy`, 'circle', 0, -70, '#3f9b62', {
      radius: 62,
    }, `${id}_trunk`),
    component(`${id}_canopy_left`, 'circle', -38, 30, '#50ad6f', {
      radius: 37,
    }, `${id}_canopy`),
    component(`${id}_canopy_right`, 'circle', 38, 30, '#50ad6f', {
      radius: 37,
    }, `${id}_canopy`),
    component(`${id}_canopy_highlight`, 'path', -9, -91, '#78c96f', {
      points: [-44, 2, -38, -19, -18, -31, -3, -21, -11, -4, -26, 7],
      tension: 0.55,
      stroke: '#78c96f',
      strokeWidth: 1,
      closed: true,
    }),
    ...[
      [-39, -72, 8],
      [28, -104, 7],
      [54, -58, 8],
      [-53, -42, 6],
    ].map(([x, y, radius], index) =>
      component(`${id}_leaf_highlight_${index + 1}`, 'circle', x, y, '#8bd276', {
        radius,
      }),
    ),
  ],
});
// Cloud
registerObjectTemplate({
  id: 'cloud',
  label: 'Cloud',
  category: 'environment',
  tags: ['cloud', 'sky', 'weather'],
  createComponents: (id) => [
    component(`${id}_puff_center`, 'circle', 0, 0, '#f7fbff', {
      radius: 34,
    }),
    component(`${id}_puff_left`, 'circle', -34, 10, '#f7fbff', {
      radius: 25,
    }),
    component(`${id}_puff_right`, 'circle', 34, 10, '#f7fbff', {
      radius: 25,
    }),
    component(`${id}_base`, 'rectangle', 0, 17, '#f7fbff', {
      width: 82,
      height: 24,
      cornerRadius: 12,
    }),
  ],
});
// Park-backdrop
registerObjectTemplate({
  id: 'park-backdrop',
  label: 'Park Sky and Meadow Backdrop',
  category: 'environment',
  tags: ['park', 'public park', 'sky', 'grass', 'meadow', 'greenery', 'background', 'landscape', 'nature'],
  createComponents: (id) => [
      component(`${id}_sky`, 'rectangle', 0, 0, '#76c9f3', {
        width: 1280,
        height: 720,
      }),
      component(`${id}_distant_treeline`, 'path', 0, 0, '#72b75e', {
        points: [
          -636, 76, -570, 54, -520, 67, -458, 38, -400, 59, -342, 32,
          -278, 57, -210, 35, -142, 62, -76, 29, -8, 55, 62, 33,
          126, 62, 198, 35, 270, 57, 338, 31, 408, 59, 475, 37,
          545, 64, 602, 42, 636, 54, 636, 360, -636, 360,
        ],
        tension: 0.35,
        stroke: '#72b75e',
        strokeWidth: 0,
        closed: true,
      }),
      component(`${id}_distant_meadow`, 'path', 0, 0, '#8bcf62', {
        points: [
          -636, 90, -520, 47, -380, 65, -235, 31, -70, 57, 110, 30,
          270, 61, 425, 35, 540, 63, 636, 42, 636, 360, -636, 360,
        ],
        tension: 0.3,
        stroke: '#8bcf62',
        strokeWidth: 0,
        closed: true,
      }),
      component(`${id}_meadow`, 'path', 0, 0, '#72c943', {
        points: [
          -636, 144, -500, 112, -345, 135, -190, 104, -25, 136,
          145, 105, 315, 142, 480, 108, 636, 134, 636, 360, -636, 360,
        ],
        tension: 0.25,
        stroke: '#72c943',
        strokeWidth: 0,
        closed: true,
      }),
  ],
});
// flower
registerObjectTemplate({
  id: 'flower',
  label: 'Garden Flower',
  category: 'environment',
  tags: ['flower', 'plant', 'garden', 'park', 'nature'],
  createComponents: (id) => [
    component(`${id}_stem`, 'rectangle', 0, 20, '#398452', {
      width: 7,
      height: 44,
      cornerRadius: 3.5,
    }),
    component(`${id}_leaf_left`, 'path', -10, 20, '#55a96a', {
      points: [-13, 0, -5, -10, 7, -12, 4, -2, -5, 3],
      tension: 0.55,
      stroke: '#398452',
      strokeWidth: 1,
      closed: true,
    }, null, -24),
    component(`${id}_leaf_right`, 'path', 11, 12, '#438f5c', {
      points: [-10, 2, -4, -8, 8, -9, 6, 1, -3, 5],
      tension: 0.55,
      stroke: '#34794d',
      strokeWidth: 1,
      closed: true,
    }, null, 24),
    ...Array.from({ length: 5 }, (_, index) => {
      const angle = (index * Math.PI * 2) / 5;
      return component(
        `${id}_petal_${index + 1}`,
        'path',
        Math.cos(angle) * 11,
        -26 + Math.sin(angle) * 11,
        ['#ef7592', '#f5ad55', '#a982dc', '#f16f61', '#f7d15c'][index],
        {
          points: [-3, -8, 5, -6, 9, 0, 5, 6, -3, 8, -7, 1],
          tension: 0.5,
          stroke: ['#c95775', '#cf8334', '#8063b8', '#c74f48', '#c19c2e'][index],
          strokeWidth: 1,
          closed: true,
        },
      );
    }),
    component(`${id}_center`, 'circle', 0, -26, '#f8d85c', {
      radius: 5,
    }),
  ],
});
// flower cluster
registerObjectTemplate({
  id: 'flower-cluster',
  label: 'Wildflower Cluster',
  category: 'environment',
  tags: ['flowers', 'wildflowers', 'garden', 'park', 'nature', 'cluster'],
  createComponents: (id) => {
    const blooms = [
      { key: 'left', x: -25, y: -27, color: '#f16f8a', radius: 7 },
      { key: 'center', x: 0, y: -39, color: '#f3bd4d', radius: 9 },
      { key: 'right', x: 26, y: -24, color: '#9a7bd2', radius: 7 },
    ];
    return [
      component(`${id}_stem_left`, 'rectangle', -20, 7, '#398452', {
        width: 6,
        height: 54,
        cornerRadius: 3,
        rotation: -8,
      }),
      component(`${id}_stem_center`, 'rectangle', 0, 4, '#438f5c', {
        width: 7,
        height: 67,
        cornerRadius: 3.5,
      }),
      component(`${id}_stem_right`, 'rectangle', 21, 9, '#34794d', {
        width: 6,
        height: 49,
        cornerRadius: 3,
        rotation: 9,
      }),
      component(`${id}_leaf_left`, 'circle', -12, 14, '#62b474', {
        radius: 9,
      }, `${id}_stem_left`, -24),
      component(`${id}_leaf_center_left`, 'circle', -11, 21, '#55a96a', {
        radius: 8,
      }, `${id}_stem_center`, -28),
      component(`${id}_leaf_center_right`, 'circle', 12, 11, '#438f5c', {
        radius: 8,
      }, `${id}_stem_center`, 26),
      component(`${id}_leaf_right`, 'circle', 11, 17, '#62b474', {
        radius: 8,
      }, `${id}_stem_right`, 24),
      ...blooms.flatMap(({ key, x, y, color, radius }) => [
        ...Array.from({ length: 5 }, (_, index) => {
          const angle = (index * Math.PI * 2) / 5;
          return component(
            `${id}_petal_${key}_${index + 1}`,
            'circle',
            x + Math.cos(angle) * radius * 1.2,
            y + Math.sin(angle) * radius * 1.2,
            color,
            { radius: radius * 0.8 },
          );
        }),
        component(`${id}_center_${key}`, 'circle', x, y, '#f8d85c', {
          radius: Math.max(4, radius * 0.48),
        }),
      ]),
    ];
  },
});
// shrub
registerObjectTemplate({
  id: 'shrub',
  label: 'Park Shrub',
  category: 'environment',
  tags: ['shrub', 'bush', 'hedge', 'plant', 'park', 'nature'],
  createComponents: (id) => [
    component(`${id}_organic_silhouette`, 'path', 0, -13, '#347d4d', {
      points: [
        -59, 15, -63, -3, -48, -19, -46, -34, -26, -42, -10, -33,
        7, -48, 27, -38, 38, -27, 56, -20, 61, -2, 52, 13,
        34, 24, 12, 20, -7, 29, -29, 22, -46, 26,
      ],
      tension: 0.55,
      stroke: '#286c43',
      strokeWidth: 3,
      closed: true,
    }),
    component(`${id}_foliage_left`, 'circle', -31, -8, '#438f5c', {
      radius: 34,
    }),
    component(`${id}_foliage_center`, 'circle', 0, -21, '#50a96b', {
      radius: 42,
    }),
    component(`${id}_foliage_right`, 'circle', 32, -6, '#3f995f', {
      radius: 32,
    }),
    component(`${id}_foliage_front`, 'circle', 0, 5, '#58ad6b', {
      radius: 28,
    }),
    component(`${id}_leaf_highlight_left`, 'circle', -18, -36, '#76c47c', {
      radius: 7,
    }),
    component(`${id}_leaf_highlight_right`, 'circle', 23, -22, '#70bd77', {
      radius: 6,
    }),
  ],
});
// rock
registerObjectTemplate({
  id: 'rock',
  label: 'Garden Rocks',
  category: 'environment',
  tags: ['rock', 'stone', 'garden', 'park', 'landscape'],
  createComponents: (id) => [
    component(`${id}_left`, 'path', -18, 3, '#858d8b', {
      points: [-20, 8, -14, -9, 1, -14, 11, -4, 8, 10, -5, 15],
      tension: 0.45,
      stroke: '#646d6a',
      strokeWidth: 2,
      closed: true,
    }),
    component(`${id}_center`, 'path', 8, -5, '#9ba29d', {
      points: [-25, 9, -21, -9, -8, -23, 8, -27, 23, -15, 26, 2, 14, 19, -7, 23],
      tension: 0.45,
      stroke: '#646d6a',
      strokeWidth: 2,
      closed: true,
    }),
    component(`${id}_right`, 'path', 31, 5, '#747d7a', {
      points: [-17, 7, -13, -8, -2, -15, 12, -9, 18, 2, 10, 13, -4, 14],
      tension: 0.45,
      stroke: '#646d6a',
      strokeWidth: 2,
      closed: true,
    }),
    component(`${id}_highlight`, 'circle', 2, -16, '#c2c7bd', {
      radius: 7,
    }),
  ],
});
// park-path
registerObjectTemplate({
  id: 'park-path',
  label: 'Park Path Segment',
  category: 'environment',
  tags: ['path', 'pathway', 'walkway', 'park', 'road', 'ground'],
  createComponents: (id) => [
    component(`${id}_surface`, 'rectangle', 0, 0, '#d6c6a7', {
      width: 170,
      height: 58,
      cornerRadius: 29,
    }),
    component(`${id}_cap_left`, 'circle', -84, 0, '#d6c6a7', {
      radius: 29,
    }),
    component(`${id}_cap_right`, 'circle', 84, 0, '#d6c6a7', {
      radius: 29,
    }),
    component(`${id}_highlight`, 'rectangle', 0, -11, '#e4d7bf', {
      width: 135,
      height: 3,
      cornerRadius: 1.5,
    }),
  ],
});
// park-path-curve
registerObjectTemplate({
  id: 'park-path-curve',
  label: 'Curved Park Path',
  category: 'environment',
  tags: ['curved path', 'continuous path', 'winding path', 'pathway', 'walkway', 'park', 'landscape'],
  createComponents: (id) => {
    const points = [
      -570, 45, -440, 17, -295, -24, -148, -54, 8, -59,
      160, -42, 300, -10, 430, -2, 570, -66,
    ];
    return [
      component(`${id}_edge`, 'path', 0, 0, '#bd9252', {
        points,
        tension: 0.28,
        stroke: '#bd9252',
        strokeWidth: 102,
        closed: false,
      }),
      component(`${id}_surface`, 'path', 0, 0, '#edcf95', {
        points,
        tension: 0.28,
        stroke: '#edcf95',
        strokeWidth: 90,
        closed: false,
      }),
      component(`${id}_highlight`, 'path', 0, -5, '#f7e2b2', {
        points,
        tension: 0.28,
        stroke: '#f7e2b2',
        strokeWidth: 3,
        closed: false,
      }),
    ];
  },
});
// park-lamp
registerObjectTemplate({
  id: 'park-lamp',
  label: 'Park Lamp',
  category: 'prop',
  tags: ['lamp', 'streetlight', 'light', 'park', 'outdoor'],
  createComponents: (id) => [
    component(`${id}_base`, 'rectangle', 0, 49, '#454d55', {
      width: 30,
      height: 12,
      cornerRadius: 5,
    }),
    component(`${id}_post`, 'rectangle', 0, 0, '#58616b', {
      width: 10,
      height: 100,
      cornerRadius: 5,
    }),
    component(`${id}_collar`, 'rectangle', 0, -46, '#414852', {
      width: 18,
      height: 8,
      cornerRadius: 4,
    }),
    component(`${id}_arm`, 'rectangle', 0, -59, '#58616b', {
      width: 42,
      height: 8,
      cornerRadius: 4,
    }),
    component(`${id}_shade`, 'rectangle', 21, -54, '#414852', {
      width: 28,
      height: 13,
      cornerRadius: 6,
    }),
    component(`${id}_globe`, 'circle', 21, -43, '#f8d778', {
      radius: 9,
    }),
    component(`${id}_glow`, 'circle', 21, -43, '#fff0b0', {
      radius: 4,
    }),
    component(`${id}_head`, 'path', 21, -66, '#303740', {
      points: [-17, 4, -13, -12, -5, -19, 5, -19, 14, -10, 18, 4],
      tension: 0.35,
      stroke: '#252b33',
      strokeWidth: 3,
      closed: true,
    }),
    component(`${id}_roof`, 'path', 21, -81, '#303740', {
      points: [-20, 5, -13, -2, 0, -6, 13, -2, 20, 5],
      tension: 0.25,
      stroke: '#252b33',
      strokeWidth: 3,
      closed: true,
    }),
    component(`${id}_finial`, 'circle', 21, -91, '#252b33', {
      radius: 5,
    }),
    component(`${id}_glass_frame`, 'path', 21, -46, '#e8b94f', {
      points: [-10, -6, -8, 4, 8, 4, 10, -6],
      tension: 0,
      stroke: '#b98632',
      strokeWidth: 2,
      closed: false,
    }),
  ],
});
// fense-segment
registerObjectTemplate({
  id: 'fence-segment',
  label: 'Garden Fence Segment',
  category: 'prop',
  tags: ['fence', 'garden', 'park', 'boundary', 'wood'],
  createComponents: (id) => [
    component(`${id}_top_rail`, 'rectangle', 0, -23, '#b98752', {
      width: 170,
      height: 10,
      cornerRadius: 4,
    }),
    component(`${id}_bottom_rail`, 'rectangle', 0, 11, '#9a6b42', {
      width: 170,
      height: 9,
      cornerRadius: 4,
    }),
    ...[-78, -39, 0, 39, 78].map((x, index) =>
      component(`${id}_picket_${index + 1}`, 'rectangle', x, -5, '#d4a46a', {
        width: 12,
        height: 68,
        cornerRadius: 5,
      }),
    ),
    ...[-85, 85].map((x, index) =>
      component(`${id}_post_${index + 1}`, 'rectangle', x, -3, '#8a593d', {
        width: 15,
        height: 78,
        cornerRadius: 5,
      }),
    ),
  ],
});
// house
registerObjectTemplate({
  id: 'house',
  label: 'House',
  category: 'building',
  tags: ['house', 'home', 'building'],
  createComponents: (id) => [
    component(`${id}_walls`, 'rectangle', 0, 22, '#f0d2a2', {
      width: 150,
      height: 115,
    }),
    component(`${id}_roof_left`, 'rectangle', -38, -69, '#a64f46', {
      width: 100,
      height: 18,
    }, `${id}_walls`, -32),
    component(`${id}_roof_right`, 'rectangle', 38, -69, '#a64f46', {
      width: 100,
      height: 18,
    }, `${id}_walls`, 32),
    component(`${id}_door`, 'rectangle', 0, 35, '#76503d', {
      width: 34,
      height: 70,
    }, `${id}_walls`),
    component(`${id}_window_left`, 'rectangle', -47, -7, '#86c8df', {
      width: 30,
      height: 30,
    }, `${id}_walls`),
    component(`${id}_window_right`, 'rectangle', 47, -7, '#86c8df', {
      width: 30,
      height: 30,
    }, `${id}_walls`),
  ],
});
// bench
registerObjectTemplate({
  id: 'bench',
  label: 'Bench',
  category: 'furniture',
  tags: ['bench', 'seat', 'park', 'outdoor'],
  createComponents: (id) => [
    component(`${id}_backrest_slats`, 'rectangle', 0, -28, '#c18a4d', {
      width: 127,
      height: 4,
      cornerRadius: 2,
    }),
    component(`${id}_seat_board_left`, 'rectangle', -48, 0, '#bb8048', {
      width: 28,
      height: 14,
      cornerRadius: 2,
    }),
    component(`${id}_seat_board_center`, 'rectangle', 0, 0, '#bb8048', {
      width: 28,
      height: 14,
      cornerRadius: 2,
    }),
    component(`${id}_seat_board_right`, 'rectangle', 48, 0, '#bb8048', {
      width: 28,
      height: 14,
      cornerRadius: 2,
    }),
    component(`${id}_seat`, 'rectangle', 0, 0, '#a87546', {
      width: 135,
      height: 18,
      cornerRadius: 4,
    }),
    component(`${id}_back`, 'rectangle', 0, -28, '#b98752', {
      width: 135,
      height: 18,
      cornerRadius: 4,
    }),
    component(`${id}_leg_left`, 'rectangle', -47, 28, '#4d5259', {
      width: 10,
      height: 48,
    }),
    component(`${id}_leg_right`, 'rectangle', 47, 28, '#4d5259', {
      width: 10,
      height: 48,
    }),
    component(`${id}_support_left`, 'rectangle', -47, -1, '#4d5259', {
      width: 8,
      height: 74,
      cornerRadius: 3,
    }, null, -8),
    component(`${id}_support_right`, 'rectangle', 47, -1, '#4d5259', {
      width: 8,
      height: 74,
      cornerRadius: 3,
    }, null, 8),
    ...[-36, 0, 36].map((x, index) =>
      component(`${id}_seat_slats_${index + 1}`, 'rectangle', x, 0, '#bb8048', {
        width: 3,
        height: 14,
        cornerRadius: 1,
      }),
    ),
  ],
});
// table
registerObjectTemplate({
  id: 'table',
  label: 'Table',
  category: 'furniture',
  tags: ['table', 'indoor', 'furniture'],
  createComponents: (id) => [
    component(`${id}_top`, 'rectangle', 0, 0, '#a87546', {
      width: 150,
      height: 20,
      cornerRadius: 4,
    }),
    component(`${id}_leg_left`, 'rectangle', -55, 48, '#76503d', {
      width: 12,
      height: 82,
    }),
    component(`${id}_leg_right`, 'rectangle', 55, 48, '#76503d', {
      width: 12,
      height: 82,
    }),
  ],
});
// chair
registerObjectTemplate({
  id: 'chair',
  label: 'Chair',
  category: 'furniture',
  tags: ['chair', 'seat', 'furniture'],
  createComponents: (id) => [
    component(`${id}_seat`, 'rectangle', 0, 0, '#56778b', {
      width: 68,
      height: 16,
    }),
    component(`${id}_back`, 'rectangle', 0, -36, '#678ca1', {
      width: 68,
      height: 16,
    }),
    component(`${id}_leg_left`, 'rectangle', -24, 28, '#4d5259', {
      width: 8,
      height: 55,
    }),
    component(`${id}_leg_right`, 'rectangle', 24, 28, '#4d5259', {
      width: 8,
      height: 55,
    }),
  ],
});
// bicycle
registerObjectTemplate({
  id: 'bicycle',
  label: 'Bicycle',
  category: 'vehicle',
  tags: ['bicycle', 'bike', 'transport', 'wheels'],
  anchors: [{ id: 'seat', x: -42, y: -42, rotation: 0 }],
  createComponents: (id) => [
    component(`${id}_rear_wheel`, 'circle', -65, 22, '#333a44', {
      radius: 38,
    }),
    component(`${id}_front_wheel`, 'circle', 65, 22, '#333a44', {
      radius: 38,
    }),
    component(`${id}_rear_spoke_a`, 'rectangle', 0, 0, '#bbc3cc', {
      width: 3,
      height: 62,
    }, `${id}_rear_wheel`, 18),
    component(`${id}_rear_spoke_b`, 'rectangle', 0, 0, '#bbc3cc', {
      width: 3,
      height: 62,
    }, `${id}_rear_wheel`, 78),
    component(`${id}_rear_spoke_c`, 'rectangle', 0, 0, '#bbc3cc', {
      width: 3,
      height: 62,
    }, `${id}_rear_wheel`, 138),
    component(`${id}_front_spoke_a`, 'rectangle', 0, 0, '#bbc3cc', {
      width: 3,
      height: 62,
    }, `${id}_front_wheel`, 18),
    component(`${id}_front_spoke_b`, 'rectangle', 0, 0, '#bbc3cc', {
      width: 3,
      height: 62,
    }, `${id}_front_wheel`, 78),
    component(`${id}_front_spoke_c`, 'rectangle', 0, 0, '#bbc3cc', {
      width: 3,
      height: 62,
    }, `${id}_front_wheel`, 138),
    component(`${id}_frame_top`, 'rectangle', 0, -7, '#dc654f', {
      width: 78,
      height: 8,
    }, null, 8),
    component(`${id}_frame_down`, 'rectangle', 0, 27, '#dc654f', {
      width: 79,
      height: 8,
    }, null, -8),
    component(`${id}_frame_rear`, 'rectangle', -32, 24, '#dc654f', {
      width: 73,
      height: 8,
    }, null, -35),
    component(`${id}_frame_front`, 'rectangle', 34, 23, '#dc654f', {
      width: 74,
      height: 8,
    }, null, 34),
    component(`${id}_seat_post`, 'rectangle', -31, -22, '#555b66', {
      width: 7,
      height: 34,
    }, null, -14),
    component(`${id}_seat`, 'rectangle', -42, -42, '#292e38', {
      width: 42,
      height: 9,
      cornerRadius: 4,
    }),
    component(`${id}_handle_post`, 'rectangle', 40, -18, '#555b66', {
      width: 7,
      height: 39,
    }, null, 14),
    component(`${id}_handlebar`, 'rectangle', 51, -35, '#292e38', {
      width: 39,
      height: 8,
    }),
    component(`${id}_pedal_crank`, 'rectangle', 0, 28, '#777e88', {
      width: 44,
      height: 5,
    }),
    component(`${id}_pedal_left`, 'rectangle', -24, 9, '#292e38', {
      width: 19,
      height: 6,
    }, `${id}_pedal_crank`),
    component(`${id}_pedal_right`, 'rectangle', 24, -9, '#292e38', {
      width: 19,
      height: 6,
    }, `${id}_pedal_crank`),
  ],
});

export function getObjectTemplateRegistry() {
  return [...templates.values()].map((template) => {
    const components = template.createComponents('{objectId}');
    return {
      id: template.id,
      label: template.label,
      category: template.category,
      tags: [...template.tags],
      kind: 'editable-vector',
      editable: true,
      anchors: (template.anchors ?? []).map((anchor) => ({ ...anchor })),
      ...templateBounds(components),
      editableParts: components.map((item) => ({
        id: item.id.replace('{objectId}_', ''),
        parentId: item.parentId?.replace('{objectId}_', '') ?? null,
        type: item.type,
        x: item.x,
        y: item.y,
        rotation: item.rotation,
        ...(item.width === undefined ? {} : { width: item.width }),
        ...(item.height === undefined ? {} : { height: item.height }),
        ...(item.radius === undefined ? {} : { radius: item.radius }),
        ...(item.points === undefined ? {} : { points: [...item.points] }),
        ...(item.tension === undefined ? {} : { tension: item.tension }),
        ...(item.closed === undefined ? {} : { closed: item.closed }),
        ...(item.stroke === undefined ? {} : { stroke: item.stroke }),
        ...(item.strokeWidth === undefined
          ? {}
          : { strokeWidth: item.strokeWidth }),
      })),
    };
  });
}

export function searchObjectTemplates(query, limit = 8) {
  return searchAssetMetadata(query, getObjectTemplateRegistry(), limit);
}

export function createObjectFromTemplate(templateId, id, x, y, name) {
  const template = templates.get(templateId);
  if (!template) {
    throw new Error(`Unknown object template "${templateId}".`);
  }
  return {
    id,
    type: 'assembly',
    name: name?.trim() || `${template.label} ${id}`,
    x,
    y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    ...(template.anchors ? { anchors: template.anchors } : {}),
    components: template.createComponents(id),
  };
}
