import cv2
import csv
import os
import argparse
import random
import torch
import numpy as np
from scipy.io import loadmat
from tqdm import tqdm
from facenet_pytorch import MTCNN, InceptionResnetV1
from typing import Dict, List, Tuple

N_FACES_THRESHOLD = 20

IMG_HEIGHT = 160
IMG_WIDTH = 160

X_TOP_LEFT_IDX = 2
Y_TOP_LEFT_IDX  = 3
X_BOT_RIGHT_IDX = 6 
Y_BOT_RIGHT_IDX = 7

TRAIN_FRAC = 0.75

SVM_TYPE = cv2.ml.SVM_C_SVC
KERNEL_TYPE = cv2.ml.SVM_LINEAR
MAX_ITER = 100
EPSILON = 1e-6

FRs = {
    "Eigen": cv2.face.EigenFaceRecognizer_create(),
    "Fisher": cv2.face.FisherFaceRecognizer_create(),
    "LBPH": cv2.face.LBPHFaceRecognizer_create(),
}


def read_labels(csv_path: str) -> Dict[int, int]:
    """
    Read labels from Caltech database .csv file and resturn as dict {id: label}
    """
    mydict: Dict[int, int] = {}
    # TODO
    with open(csv_path, newline='') as csvfile:
        reader = csv.reader(csvfile)
        for i, row in enumerate(reader, start=1):
            label = int(row[0])  # Assuming label is the content of the first column
            mydict[i] = label
    return mydict


def read_ROIs(path: str) -> np.ndarray:
    """
    Read ROI's array
    """
    rois: np.ndarray = None
    mat_data = loadmat(path)
    if "SubDir_Data" in mat_data:
        rois = mat_data["SubDir_Data"]
    return rois


def read_img_paths(dir: str) -> List[str]:
    """
    Read image file names from given directory and return as a list of str: "dir/name.jpg"
    """
    filename_list: List[str] = []

    for filename in os.listdir(dir):
        if filename.endswith(".jpg"):
            filename_list.append(os.path.join(dir, filename))
    return filename_list




def img_preprocessing(path: str, top_left: Tuple[int, int], bottom_right: Tuple[int, int]) -> torch:
    """
    Preprocess images to use them as inputs to FRs
    """
    out_img: np.ndarray = None
    out_img = cv2.imread(path)
    x1, y1 = top_left
    x2, y2 = bottom_right
    cropped_image = out_img[y1:y2, x1:x2]
    out_img = cv2.resize(cropped_image, (IMG_WIDTH, IMG_HEIGHT))
    roi_float = out_img / 255.0
    out_img = torch.from_numpy(roi_float).permute(2, 0, 1).float()
    return out_img


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument('--path', default='caltech', type=str)
    args = parser.parse_args()

    random.seed(13)

    # Read labels
    csv_path = os.path.join(args.path,"caltech_labels.csv")
    labels = read_labels(csv_path)
    
    # Read ROIs
    mat_path = os.path.join(args.path, "ImageData.mat")
    rois = read_ROIs(mat_path)

    # Read filenames
    filenames = read_img_paths(args.path)
    
    # Create train and test data
    train_img: List[np.ndarray] = []
    train_lbl: List[int] = []
    test_img: List[np.ndarray] = []
    test_lbl: List[int] = []
    n_faces = 0
    ## 
    device = torch.device('cpu')
    model = InceptionResnetV1(pretrained='vggface2').eval()
    mtcnn = MTCNN(keep_all=True, device=device)
    
    for img_path in filenames:
        # TODO
        imgIndex = int(img_path.split("_")[-1].split(".")[0])  
        label = labels[imgIndex]
        n_faces = sum(1 for i in labels  if label == labels[i])
        if n_faces >= N_FACES_THRESHOLD:
            x_top_left = int(rois[X_TOP_LEFT_IDX, imgIndex-1]), int(rois[Y_TOP_LEFT_IDX, imgIndex-1])
            x_bot_right = int(rois[X_BOT_RIGHT_IDX, imgIndex-1]), int(rois[Y_BOT_RIGHT_IDX, imgIndex-1])
            img_input = img_preprocessing(img_path,x_top_left,x_bot_right)  # FIXME
            """
            cv2.imshow("Display window", img_input)
            k = cv2.waitKey(0)
            if k ==ord("r"):
                cv2.imwrite("example.png", img_input)
            """

            if random.random() <= TRAIN_FRAC:
                train_img.append(img_input)
                train_lbl.append(label)  # FIXME
            else:
                test_img.append(img_input)
                test_lbl.append(label)  # FIXME
        
    # Convert to numpy arrays
    train_img = torch.stack(train_img).to(device)
    test_img = torch.stack(test_img).to(device)

    # Step 4: Compute embeddings
   
    embeddings_train = model(train_img).detach().cpu().numpy()
    embeddings_test = model(test_img).detach().cpu().numpy()
    # Step 5: Prepare the SVM classifier
    svm = cv2.ml.SVM_create()
    svm.setType(SVM_TYPE)
    svm.setKernel(KERNEL_TYPE)
    svm.setTermCriteria((cv2.TERM_CRITERIA_MAX_ITER, MAX_ITER, EPSILON))

    # Step 6: Train SVM on embeddings_train
    svm.train(embeddings_train, cv2.ml.ROW_SAMPLE, np.array(train_lbl))

    # Step 7: Evaluate SVM on test embeddings
    _, predictions = svm.predict(embeddings_test)
    
    #AI approach

    correct_n = 0
    for i in tqdm(range(len(test_img))):
            
        if predictions[i] == test_lbl[i]:  # Check if prediction is correct
            correct_n += 1
        # Compute and print model accuracy
    accuracy = correct_n / len(test_img)
    
    print(" accuracy = {:.2f}".format(accuracy))
