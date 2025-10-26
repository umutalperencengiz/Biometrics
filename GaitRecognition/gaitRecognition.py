import cv2
import os
import random
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score

def extract_gei(image_paths, resize_dims=(70, 210)):
    processed_images = []

    for image_path in image_paths:
        # Load image in grayscale
        img = cv2.imread(image_path, cv2.IMREAD_GRAYSCALE)
        if img is None:
            continue
        # Binarize the image
        _, binary_img = cv2.threshold(img, 127, 255, cv2.THRESH_BINARY)
        
        # Find bounding box
        contours, _ = cv2.findContours(binary_img, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            continue
        
        # Assuming the largest contour is the person
        largest_contour = max(contours, key=cv2.contourArea)
        x, y, w, h = cv2.boundingRect(largest_contour)
        
        # Extract image part inside the bounding box
        extracted_img = img[y:y+h, x:x+w]
        
        # Resize the extracted image
        resized_img = cv2.resize(extracted_img, resize_dims)
        
        # Change array type to float and append to list
        processed_images.append(resized_img.astype(float))
    gei = np.mean(processed_images, axis=0)
    return gei
    
def prepare_train_data(root,training_set,angle):
    trained_data = []
    for person_id in os.listdir(root):
        for walking_status in training_set:
            dir_path = os.path.join(root, person_id, walking_status, angle)
            image_paths = [os.path.join(dir_path, img) for img in os.listdir(dir_path) if img.endswith(('.png', '.jpg', '.jpeg')) ]
            gei = extract_gei(image_paths)
            gei_flattened = gei.flatten()
            trained_data.append((gei_flattened, person_id))

    return trained_data


def prepare_test_data(root, testing_set, angle):
    test_data = []
    for person_id in os.listdir(root):
        for walking_status in testing_set:
            dir_path = os.path.join(root, person_id, walking_status, angle)
            image_paths = [os.path.join(dir_path, img) for img in os.listdir(dir_path) if img.endswith(('.png', '.jpg', '.jpeg'))]
            gei = extract_gei(image_paths)
            gei_flattened = gei.flatten()
            test_data.append((gei_flattened, person_id))

    return test_data
 

def gait_recognition(imgRoot,angle,sample_size):
    
    walking_status = [walking_status for walking_status in os.listdir(os.path.join(imgRoot,"001"))]
    training_set = random.sample(walking_status, sample_size)
    
    for item in training_set:
        walking_status.remove(item)

    testing_set = random.sample(walking_status, 1)
    trained_data = prepare_train_data(imgRoot,training_set,angle)
    tested_data = prepare_test_data(imgRoot,testing_set,angle)

    X_train, y_train = zip(*[(data[0], data[1]) for data in trained_data])
    X_test, y_test = zip(*[(data[0], data[1]) for data in tested_data])
    
    clf = RandomForestClassifier(n_estimators=500, n_jobs=-1, random_state=2023, verbose=1, max_depth=100, max_features=100)
    clf.fit(X_train, y_train)
    
    y_pred = clf.predict(X_test)
    
    accuracy = accuracy_score(y_test, y_pred)
    
    print("-" * 50)
    print(f'Accuracy: {accuracy:.2f}')
    print("View Angle:", angle)
    print("Walking Status:", testing_set)
    print("Train Walking Status:", training_set)
    print("Sample Size:", sample_size)
    print("-" * 50)

    return clf, accuracy





if __name__ == "__main__": 
    imgRoot = "C:\\Users\\umuta\\Documents\\GaitDatasetB-silh"
    angle = "018"
    clf, accuracy = gait_recognition(imgRoot, angle, 9)

"""
Accuracy: 0.99
View Angle: 090
Walking Status: ['nm-02']
Train Walking Status: ['bg-01', 'nm-05', 'nm-03', 'cl-01', 'nm-01', 'cl-02', 'bg-02']
Sample Size: 7
--------------------------------------------------
Accuracy: 0.96
View Angle: 090
Walking Status: ['nm-05']
Train Walking Status: ['nm-03', 'nm-01', 'nm-06']
Sample Size: 3
--------------------------------------------------
Accuracy: 0.89
View Angle: 072
Walking Status: ['bg-02']
Train Walking Status: ['cl-02', 'nm-01', 'nm-05', 'nm-02', 'nm-03', 'nm-06', 'nm-04', 'bg-01', 'cl-01']
Sample Size: 9
--------------------------------------------------
Accuracy: 0.90
View Angle: 036
Walking Status: ['cl-01']
Train Walking Status: ['bg-01', 'nm-05', 'cl-02', 'nm-02', 'nm-06', 'nm-03', 'bg-02', 'nm-04']
Sample Size: 8
--------------------------------------------------
Accuracy: 0.90
View Angle: 090
Walking Status: ['nm-06']
Train Walking Status: ['bg-01', 'nm-05']
Sample Size: 2
--------------------------------------------------
Accuracy: 0.93
View Angle: 018
Walking Status: ['cl-02']
Train Walking Status: ['cl-01', 'nm-01', 'bg-01', 'nm-03', 'nm-06', 'bg-02', 'nm-04', 'nm-05', 'nm-02']
Sample Size: 9
--------------------------------------------------
"""
