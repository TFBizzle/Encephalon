import { expect, it } from "vitest";
import { said } from "./commandRun";

// ENCE-138, from ENCE-136's finding: on an ARM Linux computer whose render device Mesa's freedreno
// Vulkan driver cannot open, the run-command journey's run on saved data from a newer version
// failed although its refusal was right, since the driver's `TU: error:` lines were kept as the
// run's own. This is that run's whole stderr, as the journey's trace kept it.
const ORACLE_B_REFUSAL_STDERR = [
  "TU: error: ../src/freedreno/vulkan/tu_knl.cc:387: failed to open device /dev/dri/renderD128 (VK_ERROR_INCOMPATIBLE_DRIVER)",
  "[55492:1217/212537.887220:ERROR:ui/gl/angle_platform_impl.cc:47] Display.cpp:1119 (initialize): ANGLE Display::initialize error 12289: Could not open the default X display.",
  "ERR: Display.cpp:1119 (initialize): ANGLE Display::initialize error 12289: Could not open the default X display.",
  "[55492:1217/212537.887387:ERROR:ui/gl/egl_util.cc:92] EGL Driver message (Critical) eglInitialize: Could not open the default X display.",
  "[55492:1217/212537.887435:ERROR:ui/gl/gl_display.cc:638] eglInitialize OpenGL failed with error EGL_NOT_INITIALIZED, trying next display type",
  "[55492:1217/212537.887523:ERROR:ui/gl/angle_platform_impl.cc:47] Display.cpp:1119 (initialize): ANGLE Display::initialize error 12289: Could not open the default X display.",
  "ERR: Display.cpp:1119 (initialize): ANGLE Display::initialize error 12289: Could not open the default X display.",
  "[55492:1217/212537.887582:ERROR:ui/gl/egl_util.cc:92] EGL Driver message (Critical) eglInitialize: Could not open the default X display.",
  "[55492:1217/212537.887623:ERROR:ui/gl/gl_display.cc:638] eglInitialize OpenGLES failed with error EGL_NOT_INITIALIZED",
  "[55492:1217/212537.887662:ERROR:ui/gl/gl_display.cc:673] Initialization of all (2) EGL display types failed.",
  "[55492:1217/212537.887731:ERROR:ui/ozone/common/gl_ozone_egl.cc:26] GLDisplayEGL::Initialize failed.",
  "TU: error: ../src/freedreno/vulkan/tu_knl.cc:387: failed to open device /dev/dri/renderD128 (VK_ERROR_INCOMPATIBLE_DRIVER)",
  "[55492:1217/212537.916118:ERROR:ui/gl/angle_platform_impl.cc:47] Display.cpp:1119 (initialize): ANGLE Display::initialize error 12289: Could not open the default X display.",
  "ERR: Display.cpp:1119 (initialize): ANGLE Display::initialize error 12289: Could not open the default X display.",
  "[55492:1217/212537.916230:ERROR:ui/gl/egl_util.cc:92] EGL Driver message (Critical) eglInitialize: Could not open the default X display.",
  "[55492:1217/212537.916270:ERROR:ui/gl/gl_display.cc:638] eglInitialize OpenGL failed with error EGL_NOT_INITIALIZED, trying next display type",
  "[55492:1217/212537.916320:ERROR:ui/gl/angle_platform_impl.cc:47] Display.cpp:1119 (initialize): ANGLE Display::initialize error 12289: Could not open the default X display.",
  "ERR: Display.cpp:1119 (initialize): ANGLE Display::initialize error 12289: Could not open the default X display.",
  "[55492:1217/212537.916366:ERROR:ui/gl/egl_util.cc:92] EGL Driver message (Critical) eglInitialize: Could not open the default X display.",
  "[55492:1217/212537.916404:ERROR:ui/gl/gl_display.cc:638] eglInitialize OpenGLES failed with error EGL_NOT_INITIALIZED",
  "[55492:1217/212537.916442:ERROR:ui/gl/gl_display.cc:673] Initialization of all (2) EGL display types failed.",
  "[55492:1217/212537.916480:ERROR:ui/ozone/common/gl_ozone_egl.cc:26] GLDisplayEGL::Initialize failed.",
  "This version cannot open your saved work.",
  "Your saved work was opened by a newer version of Infinitary. Keep or reinstall a compatible alpha version, or wait for a compatible stable version. Your saved work has not been changed.",
  "[55492:1217/212537.918889:ERROR:components/viz/service/main/viz_main_impl.cc:190] Exiting GPU process due to errors during initialization",
  "",
].join("\n");

it("keeps only a refusing run's own words from a stderr that Mesa's Vulkan driver wrote into", () => {
  expect(said(ORACLE_B_REFUSAL_STDERR)).toEqual([
    "This version cannot open your saved work.",
    "Your saved work was opened by a newer version of Infinitary. Keep or reinstall a compatible alpha version, or wait for a compatible stable version. Your saved work has not been changed.",
  ]);
});
