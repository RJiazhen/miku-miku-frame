import { reactive } from "vue";
import * as T from "three";

/** Apply camera adjustments after compositing, leaving the source and editor overlays untouched. */
export function useCameraColor(renderer: T.WebGLRenderer, optics: { auto: boolean; deviceEV: number | null; temperature: number | null }) {
  const settings = reactive({ exposure: 0, balance: 0 });
  // Device corrections are already baked into the incoming video.
  function effective() {
    return {
      exposure: optics.auto && optics.deviceEV !== null ? 0 : settings.exposure,
      balance: optics.auto && optics.temperature !== null ? 0 : settings.balance,
    };
  }
  const gain = new T.Vector3();
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    uniforms: { frame: { value: null }, gain: { value: gain } },
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 sampleUV;
      void main() {
        sampleUV = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D frame;
      uniform vec3 gain;
      varying vec2 sampleUV;
      void main() {
        vec4 pixel = texture2D(frame, sampleUV);
        gl_FragColor = vec4(pixel.rgb * gain, pixel.a);
        #include <colorspace_fragment>
      }`,
  }));
  quad.frustumCulled = false;
  const screen = new T.Camera();
  let target: T.WebGLRenderTarget | undefined;
  /** Apply EV gain and a relative cool/warm white balance in linear RGB. */
  function draw(scene: T.Scene, camera: T.PerspectiveCamera) {
    const { exposure, balance } = effective();
    if (!exposure && !balance) {
      renderer.render(scene, camera);
      return;
    }
    const { width, height } = renderer.domElement;
    if (!target) {
      target = new T.WebGLRenderTarget(width, height, {
        type: renderer.extensions.has("EXT_color_buffer_float") ? T.HalfFloatType : T.UnsignedByteType,
        samples: Math.min(renderer.capabilities.maxSamples, 2),
      });
      quad.material.uniforms.frame.value = target.texture;
    }
    target.setSize(width, height);
    const warmth = 2 ** (balance / 100);
    gain.set(warmth, 1, 1 / warmth).multiplyScalar(2 ** exposure);
    renderer.setRenderTarget(target);
    try {
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(null);
    }
    renderer.render(quad, screen);
  }
  /** Release the optional full-frame buffer and its display pass. */
  function dispose() {
    target?.dispose();
    quad.material.dispose();
    quad.geometry.dispose();
  }
  return { settings, effective, draw, dispose };
}
