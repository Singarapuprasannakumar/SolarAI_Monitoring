
import os
import torch
import torch.nn as nn

from torchvision import models
from torchvision.models import Inception_V3_Weights


NUM_CLASSES = 6


class IncepViT(nn.Module):

    def __init__(
        self,
        num_classes=6,
        pretrained=False,
        embed_dim=512,
        num_heads=8,
        num_layers=4
    ):
        super().__init__()

        weights = (
            Inception_V3_Weights.DEFAULT
            if pretrained else None
        )

        self.backbone = models.inception_v3(
            weights=weights,
            aux_logits=True,
            init_weights=pretrained,
        )

        self.backbone.AuxLogits = None
        self.backbone.aux_logits = False
        self.backbone.fc = nn.Identity()

        self.projection = nn.Linear(2048, embed_dim)

        self.position_embedding = nn.Parameter(
            torch.zeros(1, 64, embed_dim)
        )

        encoder_layer = nn.TransformerEncoderLayer(
            d_model=embed_dim,
            nhead=num_heads,
            dim_feedforward=embed_dim * 4,
            dropout=0.1,
            batch_first=True,
            norm_first=True,
            activation="gelu"
        )

        self.transformer = nn.TransformerEncoder(
            encoder_layer,
            num_layers=num_layers,
            enable_nested_tensor=False,
        )

        self.norm = nn.LayerNorm(embed_dim)

        self.classifier = nn.Sequential(
            nn.Dropout(0.3),
            nn.Linear(embed_dim, 256),
            nn.GELU(),
            nn.Dropout(0.2),
            nn.Linear(256, num_classes)
        )

    def extract_features(self, x):

        b = self.backbone

        x = b.Conv2d_1a_3x3(x)
        x = b.Conv2d_2a_3x3(x)
        x = b.Conv2d_2b_3x3(x)
        x = b.maxpool1(x)

        x = b.Conv2d_3b_1x1(x)
        x = b.Conv2d_4a_3x3(x)
        x = b.maxpool2(x)

        x = b.Mixed_5b(x)
        x = b.Mixed_5c(x)
        x = b.Mixed_5d(x)

        x = b.Mixed_6a(x)
        x = b.Mixed_6b(x)
        x = b.Mixed_6c(x)
        x = b.Mixed_6d(x)
        x = b.Mixed_6e(x)

        x = b.Mixed_7a(x)
        x = b.Mixed_7b(x)
        x = b.Mixed_7c(x)

        return x

    def forward(self, x):

        x = self.extract_features(x)
        x = x.flatten(2).transpose(1, 2)
        x = self.projection(x)
        x = x + self.position_embedding
        x = self.transformer(x)
        x = x.mean(dim=1)
        x = self.norm(x)

        return self.classifier(x)


def load_models(checkpoint_dir):

    device = torch.device(
        "cuda" if torch.cuda.is_available() else "cpu"
    )

    # InceptionV3
    inception = models.inception_v3(
        weights=None,
        aux_logits=True,
        init_weights=False,
    )

    inception.AuxLogits = None
    inception.aux_logits = False

    inception.fc = nn.Linear(
        inception.fc.in_features,
        NUM_CLASSES
    )

    # IncepViT
    incepvit = IncepViT(
        num_classes=NUM_CLASSES,
        pretrained=False,
        embed_dim=512,
        num_heads=8,
        num_layers=4
    )

    # Load saved checkpoints
    inc_path = os.path.join(
        checkpoint_dir,
        "InceptionV3_best.pth"
    )

    vit_path = os.path.join(
        checkpoint_dir,
        "IncepViT_best.pth"
    )

    inc_checkpoint = torch.load(
        inc_path,
        map_location=device,
        weights_only=True
    )

    vit_checkpoint = torch.load(
        vit_path,
        map_location=device,
        weights_only=True
    )

    inception.load_state_dict(
        inc_checkpoint["model_state_dict"]
    )

    incepvit.load_state_dict(
        vit_checkpoint["model_state_dict"]
    )

    inception.to(device).eval()
    incepvit.to(device).eval()

    print("Both trained models loaded successfully!")
    print("Device:", device)

    return inception, incepvit, device
