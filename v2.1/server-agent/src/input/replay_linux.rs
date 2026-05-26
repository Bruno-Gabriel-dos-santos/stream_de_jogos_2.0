use super::{InputError, InputEvent, InputReplay};

pub struct LinuxInputReplay;

impl LinuxInputReplay {
    pub fn new() -> Self { Self }
}

impl InputReplay for LinuxInputReplay {
    fn replay(&self, event: &InputEvent) -> Result<(), InputError> {
        // Using uinput or libevdev:
        // Create a virtual input device (/dev/uinput) and inject events
        //
        // In production:
        // - Open /dev/uinput
        // - Set up device with UI_SET_EVBIT, UI_SET_KEYBIT, UI_SET_RELBIT, etc.
        // - Map key codes to Linux key codes
        // - Write input_event structs to the device
        // - Coordinates: multiply normalized by screen resolution
        log::debug!("[Input] Replay event: {:?}", event);
        Ok(())
    }
}
