import os
import torch
import cv2
from torch import nn
from torch.utils.data import DataLoader, random_split
from torchvision.datasets import ImageFolder
from torchvision import transforms as T
from torchvision import models
from sklearn.decomposition import PCA
from sklearn import svm, metrics
import numpy as np

TRAIN_PERC = 0.75


def main(path):
    # input transformations
    image_transforms = T.Compose([T.Resize(256), T.CenterCrop(224), T.ToTensor()])

    # data loader
    mmu_data = ImageFolder(root=path, transform=image_transforms)

    # split data into train and test datasets
    no_of_samples = len(mmu_data.targets)
    train_len = int(TRAIN_PERC * no_of_samples)
    test_len = no_of_samples - train_len
    train_dataset, test_dataset = random_split(mmu_data, (train_len, test_len))

    # dataset loaders
    train_loader = DataLoader(dataset=train_dataset, shuffle=True, batch_size=1)
    test_loader = DataLoader(dataset=test_dataset, shuffle=False, batch_size=1)
    
    vgg = models.vgg16(weights="VGG16_Weights.IMAGENET1K_V1")

    # Modify the classifier to include nn.Flatten() layer
    flatten_layer = nn.Flatten()
    vgg.classifier = nn.Sequential(flatten_layer)

    # extract features using VGG-16 in eval mode - save them in a list
    vgg.eval()
    train_features = []
    train_labels = []
    test_features = []
    test_labels = []
    with torch.no_grad():
        for img, label in train_loader:
            features = vgg(img)
            train_features.append(features.squeeze().cpu().detach().numpy())
            train_labels.append(label.item())
        for img, label in test_loader:
            features = vgg(img)
            test_features.append(features.squeeze().cpu().detach().numpy())
            test_labels.append(label.item())

    # Convert labels to numpy arrays
    train_labels = np.array(train_labels)
    test_labels = np.array(test_labels)

    # Perform PCA decomposition
    pca = PCA(n_components=100)  # Choose the number of components yourself
    train_features_pca = pca.fit_transform(train_features)
    test_features_pca = pca.transform(test_features)

    # Train SVM on train features and test on test features
    clf = svm.SVC()
    clf.fit(train_features_pca, train_labels)
    Y_predict = clf.predict(test_features_pca)

    # Print metrics
    print(metrics.classification_report(test_labels, Y_predict,zero_division=1))


if __name__ == "__main__":
    path_mmu = "mmuDatabase/"
    main(path_mmu)
