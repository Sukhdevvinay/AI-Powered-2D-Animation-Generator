export function buildSceneRenderSequence(objects) {
  return objects.flatMap((object) => {
    const rootPartId =
      object.type === 'character'
        ? object.parts.find((part) => part.parentId === null)?.id
        : null;
    const armsBehindBody =
      object.type === 'character'
        ? object.parts
            .filter(
              (part) =>
                part.depthOrder === 'behind' && part.parentId === rootPartId,
            )
            .map((part) => ({
              kind: 'arm',
              character: object,
              part,
            }))
        : [];
    return [...armsBehindBody, { kind: 'object', object }];
  });
}
