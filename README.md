# Driver View

A small driving game for the Osprey Racing aero tools. Windows only.

- Three events: autocross, skidpad and acceleration, with timing and a 2 second penalty per cone.
- Chase and cockpit views. Keyboard or a game controller.
- Drive the built in car, or the team car. For the team car, open Pose Assistant, capture the geometry and press **Send to Driver View**. The car lands in the shared workspace folder as `shared/car_mesh.bin`. It never goes to GitHub.

## Controls
W or Up throttle, S or Down brake (release and press again when stopped to reverse), A D or Left Right steer, C camera, R back to the start, M sound, Esc pause.
Controller: left stick steers, right trigger throttle, left trigger brake.

## Running from source
    python\python.exe run_driver_view.py
    python run_tests.py

## Where things are
- `driver_view/web/sim.js` the car, the three courses and the timing rules, with no drawing in it
- `driver_view/web/game.js` the window, `driver_view/web/cars.js` the two cars
- `driver_view/server.py` best times and the team car file
- `installer/driver_view.iss` and `.github/workflows/release.yml` build `Driver-View-Setup.exe` when a `v*` tag is pushed
