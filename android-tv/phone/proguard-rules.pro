# SPDX-License-Identifier: GPL-3.0-or-later
# kotlinx.serialization: klasy @Serializable zachowują swoje serializatory.
-keepattributes *Annotation*, InnerClasses
-keepclassmembers @kotlinx.serialization.Serializable class ** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
