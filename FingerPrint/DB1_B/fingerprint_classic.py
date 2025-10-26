import cv2
import os
import argparse
import numpy as np
from tqdm import tqdm
from sklearn.metrics import classification_report
from typing import List, Tuple


def read_img_paths(dir: str) -> List[str]:
    """
    Read image file names from given directory and return as a list of str: "dir/name.tif"
    """
    filename_list: List[str] = []
    for filename in os.listdir(dir):
        if filename.endswith(".tif"):
            filename_list.append(os.path.join(dir, filename))
    return filename_list


def img_preprocessing(path: str) -> np.ndarray:
    """
    Read image from file and convert to grayscale
    """
    image = cv2.imread(path)
    grayImage = cv2.cvtColor(image,cv2.COLOR_BGR2GRAY)


    return grayImage


def get_features(gray: np.ndarray, alg_type: str) -> Tuple[List[np.ndarray], List[np.ndarray]]:
    """
    Compute keypoints locations and their descriptors
    """
    assert alg_type == "sift" or alg_type == "orb"
    kp: List[np.ndarray] = []
    dsc: List[np.ndarray] = []

    if alg_type == "sift":
        feature_detector = cv2.SIFT_create()
    else:
        feature_detector = cv2.ORB_create()

    kp = feature_detector.detect(gray, None)
    # Compute descriptors in the detected key points
    _, dsc = feature_detector.compute(gray, kp)

    # Convert descriptors to list of numpy arrays
    dsc = [np.array(desc) for desc in dsc]

    return kp, dsc


def match_fingerprints(
    features2match: dict, features_base: dict, alg_type: str, m_coeff=0.75
) -> Tuple[List[str], List[str]]:
    assert alg_type == "sift" or alg_type == "orb"
    y_pred: List[str] = []
    y_test: List[str] = []

    matcher = cv2.BFMatcher(cv2.NORM_L2) if alg_type == "sift" else cv2.BFMatcher(cv2.NORM_HAMMING)
    
    for finger_id, finger_features in features2match.items():
        for sample in finger_features[alg_type]:
            match_descriptors = np.array(sample, dtype=np.float32 if alg_type == "sift" else np.uint8)
            best_match_id = None
            max_good_matches = -1
            
            for base_id, base_features in features_base.items():
                ref_descriptors = np.array(base_features[alg_type], dtype=np.float32 if alg_type == "sift" else np.uint8)
                matches = matcher.knnMatch(match_descriptors, ref_descriptors, k=2)
                good_matches_num = 0
                for m, n in matches:
                    if m.distance < m_coeff * n.distance:
                        good_matches_num += 1
                if good_matches_num > max_good_matches:
                    max_good_matches = good_matches_num
                    best_match_id = base_id
            
            y_pred.append(best_match_id)
            y_test.append(finger_id)

    return y_pred, y_test
     
if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--path",default='.', type=str)
    args = parser.parse_args()

    # Read filepaths
    filepaths = read_img_paths(args.path)

    # Get features
    features_base = dict()
    features2match = dict()
    for path in tqdm(filepaths):
        gray = img_preprocessing(path)
        kp_sift, dsc_sift = get_features(gray, "sift")
        kp_orb, dsc_orb = get_features(gray, "orb")
        filename = path[-9:-4]
        id_finger, id_sample = filename.split("_")
        if id_sample == "1":
            features_base[id_finger] ={"sift":dsc_sift,"orb":dsc_orb}
            
        else :  
            if id_finger not in features2match.keys():
                features2match[id_finger] = {"sift": list(), "orb": list()}
            features2match[id_finger]["sift"].append(dsc_sift)
            features2match[id_finger]["orb"].append(dsc_orb)
        
    # Match features 
    preds, gt = match_fingerprints(features2match, features_base, "sift")
    print("--- SIFT ---")
    print(classification_report(gt, preds))

    preds, gt = match_fingerprints(features2match, features_base, "orb")
    print("--- ORB ---")
    print(classification_report(gt, preds))
