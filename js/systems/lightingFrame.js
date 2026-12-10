/* js/systems/lightingFrame.js — time-cycle state -> lighting
   keyframe for lightingPresets (split from main.js Rev 18). */
export function lightingFrame(s,isWebGPU){
  return {name:s.label,sunAzimuthDeg:s.az,sunElevationDeg:s.el,
    sunColor:s.light,sunIntensity:s.lightI,shadowIntensity:s.shadowI,
    contactBlobOpacity:s.blob,backgroundIntensity:s.bg,
    environmentIntensity:s.env,
    hemisphereIntensity:s.hemiI*(isWebGPU?1:1.5),
    hemisphereSkyColor:s.hemiSky,hemisphereGroundColor:s.hemiGround,
    ambientIntensity:0,exposure:s.exposure,toneMapping:'ACESFilmic',
    fogColor:s.fog,fogNear:s.fogNear,fogFar:s.fogFar,fogDensity:s.fogDensity,
    saturation:s.sat,contrast:s.con,lampEmissive:s.street,
    oceanEnvIntensity:s.oceanEnv,oceanRoughness:s.oceanRough};
}
