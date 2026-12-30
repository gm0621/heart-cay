import {defineConfig,exports as output} from 'cf/config'
export default defineConfig({
 worker:{
  name:'heart-cay-voice',
  compatibilityDate:'2026-09-01',
  entrypoint:'./worker.mjs',
  workersDev:true,
  previewUrls:false,
  exports:{VoiceHub:output.durableObject({storage:'sqlite'})}
 }
})
