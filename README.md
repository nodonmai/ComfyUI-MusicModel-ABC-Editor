# ComfyUI-MusicModel-ABC-Editor
ABC Remixer meant for music models that use ABC notation

# Install
Clone into your ComfyUI Custom Nodes folder

```git clone https://github.com/nodonmai/ComfyUI-MusicModel-ABC-Editor```

Then restart ComfyUI

No dependencies needed, aside from the ones needed by the models themselves

Load Audio Encoder node needs:

https://huggingface.co/Comfy-Org/YuE2/blob/main/audio_encoders/sheetsage2_bf16.safetensors

# Scope
ABC remixing, randomize ABC, reorder ABC sections, extend songs by duplicating specific ABC sections or all of them, and also by appending more ABCs from other audio inputs.

# Limitations 
ABC only, doesn't do anything else to the diffusion pipeline

# Pending
Write better README
