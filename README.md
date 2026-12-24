# ComfyUI Music Model ABC Remixer+Editor+Maker
ABC Remixer, Editor and Maker, meant for music models that use ABC notation from SheetSage2 (such as YuE2 and ACE Flash).

<img src="media/node_example.png" alt="Node example">

# Install
Clone into your ComfyUI Custom Nodes folder:

```git clone https://github.com/nodonmai/ComfyUI-MusicModel-ABC-REM```

Then restart ComfyUI if it was already running, or just launch it normally.

No dependencies needed, aside from the ones needed by the models themselves.

Load Audio Encoder node needs:

https://huggingface.co/Comfy-Org/YuE2/blob/main/audio_encoders/sheetsage2_bf16.safetensors

# Usage
Check the provided examples in the example_workflows folder.

# Scope
ABC Remixing first, Editing second, Making third (and last focus). This means randomizing ABC, reordering ABC sections, extending songs by duplicating specific ABC sections or all of them, and also by appending more ABCs from other audio inputs (and many more ABC related functions).

# Limitations 
ABC only, doesn't do anything else to the diffusion pipeline.

Any focus beyond the stated (like turning it into a full music studio with WAV clip support for the DAW or Piano Roll sections and such) is beyond the extent of the project. There are already much better proper studio DAW nodes and dedicated programs for that too tbh.

I'm not a programmer, I vibecoded all of this. Adding pull requests is objectively a security risk for everyone involved, so none enabled.

Node is provided as is.

# Credits & Thanks
Gemini Hydrogen for most of the initial development and most of the code and functions.

Gemini Helium for additional tweaks.

Deepseek V4.1 Flash 1214 for more tweaks and UI polishing, and code since switching to it.

SheetSage2 team for ABC notation nodes.

YuE2 and ACE teams for their models.

ComfyUI for native implementation of SheetSage2.

Noire for Piano Roll and DAW suggestions.

# Pending
Write better README.
