import React from 'react';
import {
  Circle,
  Ellipse,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Stage,
  Text,
} from 'react-konva';
import {
  evaluateObjectAtFrame,
} from './animation.js';
import {
  createDefaultCamera,
  evaluateCameraAtFrame,
} from './camera.js';
import {
  CHARACTER_OUTLINE,
} from './character.js';
import { evaluateProjectAtFrame } from './sceneEvaluation.js';
import { buildSceneRenderSequence } from './sceneRenderOrder.js';

function renderCharacterPart(character, part, frame) {
  const displayedPart = evaluateObjectAtFrame(part, frame);
  return (
    <Group
      key={part.id}
      x={displayedPart.x}
      y={displayedPart.y}
      rotation={displayedPart.rotation}
      scaleX={displayedPart.scaleX ?? 1}
      scaleY={displayedPart.scaleY ?? 1}
      opacity={displayedPart.opacity ?? 1}
    >
      {displayedPart.shape === 'ellipse' ? (
        <Ellipse
          x={displayedPart.shapeOffsetX ?? 0}
          y={displayedPart.shapeOffsetY ?? 0}
          width={displayedPart.width}
          height={displayedPart.height}
          fill={displayedPart.fill}
          stroke={CHARACTER_OUTLINE}
          strokeWidth={displayedPart.role === 'detail' ? 0.8 : 1.6}
        />
      ) : displayedPart.shape === 'line' ? (
        <Line
          points={displayedPart.points}
          stroke={displayedPart.stroke}
          strokeWidth={displayedPart.strokeWidth ?? 2}
          tension={displayedPart.tension ?? 0}
          lineCap="round"
          lineJoin="round"
        />
      ) : (
        <Rect
          x={(displayedPart.shapeOffsetX ?? 0) - displayedPart.width / 2}
          y={(displayedPart.shapeOffsetY ?? 0) - displayedPart.height / 2}
          width={displayedPart.width}
          height={displayedPart.height}
          cornerRadius={displayedPart.cornerRadius}
          fill={displayedPart.fill}
          stroke={CHARACTER_OUTLINE}
          strokeWidth={displayedPart.role === 'detail' ? 0.8 : 1.6}
        />
      )}
      {character.parts
        .filter(
          (child) =>
            child.parentId === part.id && child.depthOrder === undefined,
        )
        .map((child) => renderCharacterPart(character, child, frame))}
    </Group>
  );
}

function renderDetachedArm(character, part, frame) {
  const torso = character.parts.find((candidate) => candidate.parentId === null);
  if (!torso) return null;
  const displayedTorso = evaluateObjectAtFrame(torso, frame);
  return (
    <Group
      key={`depth-${character.id}-${part.id}`}
      x={character.x}
      y={character.y}
      rotation={character.rotation ?? 0}
      scaleX={character.scaleX ?? 1}
      scaleY={character.scaleY ?? 1}
      opacity={character.opacity ?? 1}
    >
      <Group
        x={displayedTorso.x}
        y={displayedTorso.y}
        rotation={displayedTorso.rotation ?? 0}
        scaleX={displayedTorso.scaleX ?? 1}
        scaleY={displayedTorso.scaleY ?? 1}
        opacity={displayedTorso.opacity ?? 1}
      >
        {renderCharacterPart(character, part, frame)}
      </Group>
    </Group>
  );
}

function renderAssemblyComponent(object, component, frame) {
  const displayed = evaluateObjectAtFrame(component, frame);
  const children = object.components.filter(
    (item) => item.parentId === component.id,
  );
  return (
    <Group
      key={displayed.id}
      x={displayed.x}
      y={displayed.y}
      rotation={displayed.rotation ?? 0}
      scaleX={displayed.scaleX ?? 1}
      scaleY={displayed.scaleY ?? 1}
      opacity={displayed.opacity ?? 1}
    >
      {displayed.type === 'group' ? null : displayed.type === 'rectangle' ? (
        <Rect
          x={-displayed.width / 2}
          y={-displayed.height / 2}
          width={displayed.width}
          height={displayed.height}
          cornerRadius={displayed.cornerRadius}
          fill={displayed.fill}
          fillEnabled={displayed.fillEnabled}
          stroke={displayed.stroke}
          strokeEnabled={displayed.strokeEnabled}
          strokeWidth={displayed.strokeWidth}
        />
      ) : displayed.type === 'circle' ? (
        <Circle
          radius={displayed.radius}
          fill={displayed.fill}
          fillEnabled={displayed.fillEnabled}
          stroke={displayed.stroke}
          strokeEnabled={displayed.strokeEnabled}
          strokeWidth={displayed.strokeWidth}
        />
      ) : displayed.type === 'path' ? (
        <Line
          points={displayed.points}
          tension={displayed.tension}
          closed={displayed.closed}
          fill={displayed.fill}
          fillEnabled={displayed.fillEnabled}
          stroke={displayed.stroke}
          strokeEnabled={displayed.strokeEnabled}
          strokeWidth={displayed.strokeWidth}
          lineCap={displayed.strokeLinecap}
          lineJoin={displayed.strokeLinejoin}
        />
      ) : (
        <Text
          x={-displayed.width / 2}
          y={-(displayed.fontSize * 1.3) / 2}
          text={displayed.text}
          width={displayed.width}
          fontSize={displayed.fontSize}
          fontFamily="Arial"
          align={displayed.align}
          fill={displayed.fill}
          fillEnabled={displayed.fillEnabled}
          stroke={displayed.stroke}
          strokeEnabled={displayed.strokeEnabled}
          strokeWidth={displayed.strokeWidth}
        />
      )}
      {children.map((child) => renderAssemblyComponent(object, child, frame))}
    </Group>
  );
}

function StorySceneLayer({
  project,
  frame,
  stageWidth,
  stageHeight,
  assetImages,
  opacity = 1,
  globalCompositeOperation = 'source-over',
}) {
  const displayObjects = evaluateProjectAtFrame(
    { objects: project.objects },
    frame,
  );
  const camera = evaluateCameraAtFrame(
    project.camera ?? createDefaultCamera(stageWidth, stageHeight),
    frame,
  );
  const renderSequence = buildSceneRenderSequence(displayObjects);

  return (
    <Layer
      x={stageWidth / 2 - camera.x * camera.zoom}
      y={stageHeight / 2 - camera.y * camera.zoom}
      scaleX={camera.zoom}
      scaleY={camera.zoom}
      opacity={opacity}
      globalCompositeOperation={globalCompositeOperation}
      listening={false}
    >
      {renderSequence.map(({ kind, object, character, part }) => {
        if (kind === 'arm') return renderDetachedArm(character, part, frame);
        const sharedProps = {
          x: object.x,
          y: object.y,
          rotation: object.rotation ?? 0,
          scaleX: object.scaleX ?? 1,
          scaleY: object.scaleY ?? 1,
          opacity: object.opacity ?? 1,
          fill: object.fill,
          listening: false,
        };
        if (object.type === 'character') {
          return (
            <Group key={object.id} {...sharedProps}>
              {object.parts
                .filter(
                  (item) =>
                    item.parentId === null && item.depthOrder === undefined,
                )
                .map((item) =>
                  renderCharacterPart(object, item, frame),
                )}
            </Group>
          );
        }
        if (object.type === 'assembly') {
          return (
            <Group key={object.id} {...sharedProps}>
              {object.components
                .filter((component) => component.parentId === null)
                .map((component) =>
                  renderAssemblyComponent(object, component, frame),
                )}
            </Group>
          );
        }
        if (object.type === 'rectangle') {
          return (
            <Rect
              key={object.id}
              {...sharedProps}
              width={object.width}
              height={object.height}
              cornerRadius={4}
            />
          );
        }
        if (object.type === 'circle') {
          return <Circle key={object.id} {...sharedProps} radius={object.radius} />;
        }
        if (object.type === 'image') {
          const image = assetImages?.[object.assetId];
          return image ? (
            <KonvaImage
              key={object.id}
              {...sharedProps}
              image={image}
              width={object.width}
              height={object.height}
              offsetX={(object.originX ?? 0) * object.width}
              offsetY={(object.originY ?? 0) * object.height}
            />
          ) : null;
        }
        return (
          <Text
            key={object.id}
            {...sharedProps}
            text={object.text}
            width={object.width}
            fontSize={object.fontSize}
            fontFamily="Arial"
            align={object.align}
          />
        );
      })}
    </Layer>
  );
}

export default function StoryPreview({
  story,
  position,
  assetImagesByScene,
  stageWidth,
  stageHeight,
}) {
  const outgoingScene = story.scenes.find(
    (scene) => scene.id === position?.fromSceneId,
  );
  const incomingScene = story.scenes.find(
    (scene) =>
      scene.id ===
      (position?.kind === 'transition'
        ? position.toSceneId
        : position?.sceneId),
  );
  const isCrossDissolve =
    position?.kind === 'transition' &&
    position.transition.type === 'cross-dissolve';

  if (!position || !incomingScene) return null;

  if (isCrossDissolve && outgoingScene) {
    const outgoingFrame = Math.round(
      outgoingScene.project.durationSeconds * 30,
    );
    return (
      <div
        role="img"
        aria-label={`Cross-dissolve from ${outgoingScene.name} to ${incomingScene.name}`}
      >
        <Stage width={stageWidth} height={stageHeight}>
          <StorySceneLayer
            project={outgoingScene.project}
            frame={outgoingFrame}
            stageWidth={stageWidth}
            stageHeight={stageHeight}
            assetImages={assetImagesByScene?.[outgoingScene.id]}
            opacity={1 - position.progress}
          />
          <StorySceneLayer
            project={incomingScene.project}
            frame={0}
            stageWidth={stageWidth}
            stageHeight={stageHeight}
            assetImages={assetImagesByScene?.[incomingScene.id]}
            opacity={position.progress}
            globalCompositeOperation="lighter"
          />
        </Stage>
      </div>
    );
  }

  let project = incomingScene.project;
  let frame = position.kind === 'scene' ? position.localFrame : 0;
  let overlay = null;
  if (position.kind === 'transition') {
    if (position.progress < 0.5 && outgoingScene) {
      project = outgoingScene.project;
      frame = Math.round(project.durationSeconds * 30);
    }
    const opacity =
      position.progress < 0.5
        ? position.progress * 2
        : (1 - position.progress) * 2;
    overlay = (
      <Layer listening={false}>
        <Rect
          width={stageWidth}
          height={stageHeight}
          fill={position.transition.color}
          opacity={opacity}
          listening={false}
        />
      </Layer>
    );
  }
  const sceneId =
    position.kind === 'transition' && position.progress < 0.5
      ? position.fromSceneId
      : incomingScene.id;

  return (
    <Stage
      width={stageWidth}
      height={stageHeight}
      aria-label={`Read-only story preview: ${incomingScene.name}`}
    >
      <StorySceneLayer
        project={project}
        frame={frame}
        stageWidth={stageWidth}
        stageHeight={stageHeight}
        assetImages={assetImagesByScene?.[sceneId]}
      />
      {overlay}
    </Stage>
  );
}
