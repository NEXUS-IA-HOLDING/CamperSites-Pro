export interface LevelerWheelRamps {
  frontLeft: number;
  frontRight: number;
  rearLeft: number;
  rearRight: number;
}

/**
 * Calcula elevación recomendada en cm por rueda (batalla ~3.4m => ~5.9 cm/°, vía ~1.8m => ~3.1 cm/°).
 * pitch > 0: morro elevado -> elevar trasera. pitch < 0: morro caído -> elevar delantera.
 * roll > 0: inclinada a la derecha -> elevar lado derecho. roll < 0: inclinada a la izquierda -> elevar lado izquierdo.
 */
export function calculateLevelerWheelRamps(
  effectivePitch: number,
  effectiveRoll: number
): LevelerWheelRamps {
  let frontLeft = 0;
  let frontRight = 0;
  let rearLeft = 0;
  let rearRight = 0;

  if (effectivePitch < -0.8) {
    const cm = Math.round(Math.abs(effectivePitch) * 5.9);
    frontLeft += cm;
    frontRight += cm;
  } else if (effectivePitch > 0.8) {
    const cm = Math.round(effectivePitch * 5.9);
    rearLeft += cm;
    rearRight += cm;
  }

  if (effectiveRoll < -0.8) {
    const cm = Math.round(Math.abs(effectiveRoll) * 3.1);
    frontLeft += cm;
    rearLeft += cm;
  } else if (effectiveRoll > 0.8) {
    const cm = Math.round(effectiveRoll * 3.1);
    frontRight += cm;
    rearRight += cm;
  }

  return { frontLeft, frontRight, rearLeft, rearRight };
}
