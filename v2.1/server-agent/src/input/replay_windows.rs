use super::{InputError, InputEvent, InputReplay, Modifiers};

pub struct WindowsInputReplay;

impl WindowsInputReplay {
    pub fn new() -> Self { Self }
}

impl InputReplay for WindowsInputReplay {
    fn replay(&self, event: &InputEvent) -> Result<(), InputError> {
        // Using Windows SendInput API:
        // Map InputEvent to INPUT structs and call SendInput
        // For keyboard: use INPUT_KEYBOARD with VK codes
        // For mouse: use INPUT_MOUSE with absolute/relative coordinates
        //
        // In production:
        // - Keyboard: Map key codes to virtual key codes, set KEYEVENTF_SCANCODE
        // - Mouse: Use MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE with normalized coords
        // - Coordinates: multiply normalized (0-1) by 65535 for absolute positioning
        log::debug!("[Input] Replay event: {:?}", event);
        Ok(())
    }
}
