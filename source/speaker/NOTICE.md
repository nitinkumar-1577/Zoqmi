# Local speaker model notice

ZOQMI downloads `wespeaker_en_voxceleb_resnet34.onnx` from the official
sherpa-onnx speaker-recognition model release during the Windows build.

- Model source: https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models
- Runtime: sherpa-onnx-node (Apache-2.0)
- Model provenance: WeSpeaker ResNet34 trained on VoxCeleb.
- WeSpeaker states that VoxCeleb-based pretrained models follow CC BY 4.0:
  https://github.com/wenet-e2e/wespeaker/blob/master/docs/pretrained.md#model-license
- Model SHA-256:
  `6928c40c3b5c695352998c261cb6f2250c4e52a991e324c0f63c2e10fe7c31f8`

The model and speaker embeddings are used locally for speaker verification.
ZOQMI does not upload the stored voice print.
