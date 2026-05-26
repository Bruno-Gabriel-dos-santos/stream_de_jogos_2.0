use super::{InputError, InputEvent, InputReplay};

pub struct MacInputReplay;

impl MacInputReplay {
    pub fn new() -> Result<Self, InputError> { Ok(Self) }
}

impl InputReplay for MacInputReplay {
    fn replay(&self, event: &InputEvent) -> Result<(), InputError> {
        // Using CGEvent API:
        // CGEventCreateKeyboardEvent for key events
        // CGEventCreateMouseEvent for mouse events
        // CGEventPost to kCGHIDEventTap
        //
        // In production:
        // - Keyboard: Map key codes to CGKeyCode
        // - Mouse: Use kCGMouseButtonLeft etc., normalized coords to CGPoint
        // - Requires accessibility permissions (AXIsProcessTrusted)
        log::debug!("[Input] Replay event: {:?}", event);
        Ok(())
    }
}
