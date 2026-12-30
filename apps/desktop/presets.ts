export type Arm = [number, number, number];
type Pose = { left: Arm; right: Arm; tilt: number };
const relaxed: Arm = [-39, 0, 0];
// Angles in degrees from this PMX's A-pose, mirrored about the body center.
export const poses: Record<string, Pose> = {
  自然站立: { left: relaxed, right: relaxed, tilt: 0 },
};
export const expressions: Record<string, Record<string, number>> = {
  自然: {},
  微笑: { 口角上げ: 0.9, にこり: 0.45, 笑い目: 0.4 },
  开怀笑: { 笑い: 1, わらい: 0.85, にこり: 0.65 },
  眨单眼: { ウィンク: 1, 口角上げ: 0.7, あ: 0.35 },
  惊讶: { びっくり: 0.58, お: 0.75, 上: 0.32 },
};
export const poseNames = Object.keys(poses);
export const expressionNames = Object.keys(expressions);
