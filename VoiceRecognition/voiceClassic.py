import os
import numpy as np
import librosa
from sklearn.mixture import GaussianMixture

def extract_features_and_fit_gmm(train_path, n_mfcc, n_components, random_state):
    gmm_collection = []
    
    # Iterate over each training recording
    for i in range(1, 10):  
        filename = f"s{i}.wav"
        file_path = os.path.join(train_path, filename)
        
        try:
            y, sr = librosa.load(file_path)
            # Extract MFCC features
            mfcc = librosa.feature.mfcc(y=y, sr=sr, n_mfcc=n_mfcc)
            mfcc = np.transpose(mfcc)  
            if len(mfcc) < n_components:
                raise ValueError(f"Insufficient frames for {filename}")
            # Fit GMM to MFCC features
            gmm = GaussianMixture(n_components=n_components, random_state=random_state).fit(mfcc)
            
            
            # Append fitted GMM to collection
            gmm_collection.append(gmm)
            
        except Exception as e:
            print(f"Error processing {file_path}: {e}")
    
    return gmm_collection

def classify_test_recordings(test_path, gmm_collection, n_mfcc):
    results = []
    for i in range(1, 10):  
        filename = f"s{i}.wav"
        file_path = os.path.join(test_path, filename)
        try:
            y, sr = librosa.load(file_path)
            
            # Extract MFCC features
            mfcc = librosa.feature.mfcc(y=y, sr=sr, n_mfcc=n_mfcc)
            mfcc = np.transpose(mfcc)  
            
            
            # Calculate scores for each GMM in the collection
            scores = [gmm.score(mfcc) for gmm in gmm_collection]
            
            # Determine the detected speaker with the maximum score
            detected_speaker = np.argmax(scores) + 1  
            results.append(detected_speaker)
            
        except Exception as e:
            print(f"Error processing {file_path}: {e}")
    
    return results

def main():
    train_path = "Voice Dataset/train"
    test_path = "Voice Dataset/test"
    n_mfcc = 17
    n_components = 17
    random_state = 0
    
    # Train GMMs on the train recordings
    gmm_collection = extract_features_and_fit_gmm(train_path, n_mfcc, n_components, random_state)
    
    # Classify test recordings using trained GMMs
    results = classify_test_recordings(test_path, gmm_collection, n_mfcc)
    print("Detected Speakers (Test Recordings):", results)  
    """
    Results for different values
    n_mfcc changes and results:
    n_mfcc = 18 n_components = 32 Detected Speakers (Test Recordings): [9, 9, 9, 9, 9, 9, 9, 9, 9]
    n_mfcc = 20 n_components = 32 Detected Speakers (Test Recordings): [1, 2, 6, 4, 5, 6, 7, 8, 9]
    n_mfcc = 25 n_components = 32 Detected Speakers (Test Recordings): [1, 2, 8, 4, 5, 6, 7, 8, 9]                      
    n_mfcc = 30 n_components = 32 Detected Speakers (Test Recordings): [1, 2, 7, 4, 5, 6, 7, 8, 9]
    n_mfcc = 40 n_components = 32 Detected Speakers (Test Recordings): [1, 2, 7, 4, 5, 6, 7, 8, 9]
    n_mfcc = 50 n_components = 32 Detected Speakers (Test Recordings): [4, 2, 7, 4, 5, 6, 7, 8, 9]         

    n_components changes and results:
    n_mfcc = 39 n_components = 16 Detected Speakers (Test Recordings): [1, 2, 8, 4, 5, 6, 7, 8, 9]  
    n_mfcc = 39 n_components = 20 Detected Speakers (Test Recordings): [4, 2, 7, 4, 5, 6, 7, 8, 9]
    n_mfcc = 39 n_components = 22 Detected Speakers (Test Recordings): [1, 2, 7, 4, 5, 6, 8, 8, 9]
    n_mfcc = 39 n_components = 32 Detected Speakers (Test Recordings): [1, 2, 7, 4, 5, 6, 7, 8, 9]
    n_mfcc = 39 n_components = 45 Detected Speakers (Test Recordings): [1, 2, 7, 4, 5, 6, 7, 8, 9]
    n_mfcc = 39 n_components = 50  Error processing Voice Dataset/train\s1.wav: Insufficient frames for s1.wav
                                    Error processing Voice Dataset/train\s2.wav: Insufficient frames for s2.wav
                                    Error processing Voice Dataset/train\s3.wav: Insufficient frames for s3.wav
                                    Detected Speakers (Test Recordings): [1, 5, 4, 1, 2, 3, 4, 5, 6]
    n_mfcc and n_components changes and results:
    n_mfcc = 45 n_components = 45 Detected Speakers (Test Recordings): [4, 2, 7, 4, 5, 6, 7, 8, 9]
    n_mfcc = 30 n_components = 30 Detected Speakers (Test Recordings): [1, 2, 7, 4, 5, 6, 7, 8, 9]
    n_mfcc = 25 n_components = 25 Detected Speakers (Test Recordings): [1, 2, 6, 4, 5, 6, 7, 8, 9]
    n_mfcc = 17 n_components = 17 Detected Speakers (Test Recordings): [9, 9, 9, 9, 9, 9, 9, 9, 9]
    """

if __name__ == "__main__":
    main()
