import re
from pathlib import Path
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.compose import ColumnTransformer
from sklearn.preprocessing import StandardScaler, OneHotEncoder
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score

DATA = Path('ci_data.csv')

def clean_text(text: str) -> str:
    noise_pattern = r"""(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})|(\*{0,2}\d{4,6})|(USD|EUR|RUB|KZT|KGS|GBP)|([A-Z]{2}\d{6,})|(\d{6,})"""
    text = text or ''
    text = re.sub(noise_pattern, ' ', text, flags=re.IGNORECASE)
    text = re.sub(r'[^\w\sа-яА-ЯёЁ]+', ' ', text)
    text = re.sub(r'\s+', ' ', text).strip().lower()
    return text

def build_features(df: pd.DataFrame, ref_map=None):
    df = df.copy()
    df['text'] = df['RefNo'].fillna('').apply(clean_text)
    df['amount'] = (df.get('Deposit', 0).fillna(0) - df.get('Withdrawal', 0).fillna(0))
    df['log_amount'] = np.sign(df['amount']) * np.log1p(np.abs(df['amount']))
    df['balance'] = df.get('Balance', 0).fillna(0)
    # bins
    df['withdrawal_bin'] = pd.qcut(df['Withdrawal'].fillna(0), q=5, duplicates='drop')
    df['deposit_bin'] = pd.qcut(df['Deposit'].fillna(0), q=5, duplicates='drop')
    df['balance_bin'] = pd.qcut(df['balance'], q=5, duplicates='drop')
    df['large_withdrawal'] = (df['Withdrawal'] > df['Withdrawal'].quantile(0.9)).astype(int)
    df['large_deposit'] = (df['Deposit'] > df['Deposit'].quantile(0.9)).astype(int)
    # refno majority from train
    if ref_map is not None:
        df['ref_majority'] = df['RefNo'].map(ref_map)
    return df

def train_eval(df):
    # drop rare labels <2
    counts = df['Category'].value_counts()
    keep = counts[counts>=2].index
    df = df[df['Category'].isin(keep)].copy()

    # split
    train_df, test_df = train_test_split(df, test_size=0.2, stratify=df['Category'], random_state=42)
    ref_majority = train_df.groupby('RefNo')['Category'].agg(lambda s: s.value_counts().idxmax())
    train_df = build_features(train_df, ref_map=ref_majority)
    test_df = build_features(test_df, ref_map=ref_majority)

    feature_cols = ['text']
    num_cols = ['amount','log_amount','balance']
    cat_cols = ['withdrawal_bin','deposit_bin','balance_bin','ref_majority']
    bin_cols = ['large_withdrawal','large_deposit']
    text = ('tfidf', TfidfVectorizer(max_features=20000, ngram_range=(1,2)), 'text')
    num = ('num', Pipeline([('imputer', SimpleImputer()), ('scaler', StandardScaler())]), num_cols + bin_cols)
    cat = ('cat', OneHotEncoder(handle_unknown='ignore'), cat_cols)
    pre = ColumnTransformer([text, num, cat])
    clf = LogisticRegression(max_iter=600, n_jobs=-1, class_weight='balanced')
    pipe = Pipeline([('pre', pre), ('clf', clf)])

    X_train, y_train = train_df.drop(columns=['Category']), train_df['Category']
    X_test, y_test = test_df.drop(columns=['Category']), test_df['Category']
    pipe.fit(X_train, y_train)
    y_pred = pipe.predict(X_test)
    return {
        'accuracy': accuracy_score(y_test, y_pred),
        'macro_f1': f1_score(y_test, y_pred, average='macro'),
        'weighted_f1': f1_score(y_test, y_pred, average='weighted'),
        'n_train': len(train_df),
        'n_test': len(test_df),
        'ref_rules': ref_majority.shape[0]
    }

if __name__ == '__main__':
    df = pd.read_csv(DATA, encoding='utf-8-sig')
    res = train_eval(df)
    print(res)
