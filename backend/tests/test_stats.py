import numpy as np
import pytest

from app.stats import icc_3_1, mdc95_from, theil_sen_level


def test_icc_perfect_agreement_is_one():
    x = np.array([[1.0, 1.0, 1.0], [2.0, 2.0, 2.0], [5.0, 5.0, 5.0]])
    assert icc_3_1(x) == pytest.approx(1.0)


def test_icc_matches_shrout_fleiss_example():
    # Shrout & Fleiss (1979) Table 2: ICC(3,1) = 0.71
    x = np.array([[9, 2, 5, 8], [6, 1, 3, 2], [8, 4, 6, 8], [7, 1, 2, 6], [10, 5, 6, 9], [6, 2, 4, 7]], float)
    assert icc_3_1(x) == pytest.approx(0.7148, abs=1e-3)


def test_icc_cross_check_pingouin():
    pg = pytest.importorskip("pingouin")
    import pandas as pd
    rng = np.random.default_rng(1)
    true = rng.normal(3, 0.5, 8)
    x = true[:, None] + rng.normal(0, 0.15, (8, 5))
    df = pd.DataFrame([(i, j, x[i, j]) for i in range(8) for j in range(5)], columns=["s", "r", "v"])
    tab = pg.intraclass_corr(df, targets="s", raters="r", ratings="v").set_index("Type")["ICC"]
    ref = tab["ICC3"] if "ICC3" in tab else tab["ICC(C,1)"]  # pingouin < 0.7 / >= 0.7 naming
    assert icc_3_1(x) == pytest.approx(ref, abs=1e-9)


def test_mdc_formula():
    sem, mdc = mdc95_from(sd=0.5, icc=0.84)
    assert sem == pytest.approx(0.5 * np.sqrt(0.16))
    assert mdc == pytest.approx(1.96 * np.sqrt(2) * sem)


def test_theil_sen_level_robust_to_one_outlier():
    t = np.arange(10.0)
    y = 2.0 + 0.1 * t
    y[9] = -50  # one bad check
    assert theil_sen_level(t, y, at=9.0) == pytest.approx(2.9, abs=0.05)
